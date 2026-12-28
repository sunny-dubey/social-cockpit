package app.socialcockpit;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Outline;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.accessibility.AccessibilityManager;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.DecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.Toast;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.webkit.ScriptHandler;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Set;

/** Shows X with the extension's filter running in the page, and the control panel as a sheet over it. */
public final class MainActivity extends Activity {
    private static final String HOME = "https://x.com/home";
    private static final Set<String> X_PAGES = Set.of("https://x.com", "https://twitter.com");
    private static final String SETTINGS = "settings";
    private static final int PICK_FILES = 1;
    private static final int LOOK_EVERY_MS = 120;
    private static final int SLOW_AFTER_MS = 10_000;

    private SharedPreferences saved;
    private String feedScript;
    private ScriptHandler installed;
    private FrameLayout root;
    private WebView feed;
    private SwipeRefreshLayout pull;
    private boolean noPull;
    private LoadingView loading;
    private long loadingSince; // 0 while the page is showing
    private boolean failed;
    private final Runnable look = this::look;
    private FrameLayout sheet; // slides up from the bottom, with the panel in it
    private WebView panel;
    private boolean panelLoaded;
    private View outside;
    private boolean buttonAway;
    private boolean signedOut;
    private boolean typing;
    private ImageButton button;
    private WebView signIn;
    private View video;
    private WebChromeClient.CustomViewCallback videoClosed;
    private ValueCallback<Uri[]> filesPicked;
    private boolean restarting;
    private volatile boolean panelOpen; // also read by the panel's own thread

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        saved = getSharedPreferences("cockpit", MODE_PRIVATE);
        root = new FrameLayout(this);
        setContentView(root);
        keepClearOfSystemBars();
        matchPhoneTheme();

        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            // Without this the filter would start too late, so say so instead of showing an unfiltered feed.
            Toast.makeText(this, "Update Android System WebView in the Play Store, then open Social Cockpit again.", Toast.LENGTH_LONG).show();
            finish();
            return;
        }
        try {
            feedScript = readAsset("feed.js");
        } catch (IOException e) {
            throw new IllegalStateException("The app was built without its filter", e);
        }
        addFeed();
        addLoading();
        addPanel();
        addButton();
        installFilter();
        if (state == null || feed.restoreState(state) == null) feed.loadUrl(HOME);
    }

    // ---- X ----

    @SuppressLint("SetJavaScriptEnabled")
    private void addFeed() {
        feed = new WebView(this);
        feed.getSettings().setJavaScriptEnabled(true);
        feed.getSettings().setDomStorageEnabled(true);
        feed.getSettings().setAllowFileAccess(false);
        // Otherwise a new window, such as Apple's sign-in, replaces X and leaves a blank page.
        feed.getSettings().setSupportMultipleWindows(true);
        CookieManager.getInstance().setAcceptCookie(true);
        feed.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || isX(request.getUrl())) return false;
                openOutside(request.getUrl());
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) {
                showLoading();
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                signedOut = isSignIn(Uri.parse(url));
                updateButton();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) return;
                showLoading();
                failed = true;
                loading.say("Can't reach X. Check your internet connection.", false);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return restart();
            }
        });
        feed.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean tapped, Message result) {
                if (!tapped) return false;
                openWindow(result);
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback closed) {
                if (video != null) {
                    closed.onCustomViewHidden();
                    return;
                }
                video = view;
                videoClosed = closed;
                view.setBackgroundColor(0xFF000000);
                root.addView(view, fill());
                fullScreen(true);
            }

            @Override
            public void onHideCustomView() {
                closeVideo();
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> picked, FileChooserParams params) {
                if (filesPicked != null) filesPicked.onReceiveValue(null);
                filesPicked = picked;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILES);
                } catch (ActivityNotFoundException e) {
                    filesPicked = null;
                    return false;
                }
                return true;
            }
        });
        // Out of the way while you read on, and back when you scroll up, like X's own bar.
        feed.setOnScrollChangeListener((v, x, y, oldX, oldY) -> {
            if (y < dp(80)) moveButton(false);
            else if (Math.abs(y - oldY) > dp(3)) moveButton(y > oldY);
        });
        addPull();
    }

    /** Pull down at the top of the feed to refresh it. */
    @SuppressLint("ClickableViewAccessibility") // it only looks at touches, and leaves them to the page
    private void addPull() {
        pull = new SwipeRefreshLayout(this);
        pull.setColorSchemeColors(0xFF1D9BF0);
        // X's page asks to keep every touch to itself, which would rule out pulling.
        pull.setLegacyRequestDisallowInterceptTouchEventEnabled(true);
        pull.setOnChildScrollUpCallback((parent, child) -> noPull || feed.getScrollY() > 0);
        pull.setOnRefreshListener(() -> {
            tick(pull);
            pull.setRefreshing(false); // the loading screen takes over
            reload();
        });
        feed.setOnTouchListener((v, event) -> {
            int action = event.getActionMasked();
            // A pull can only start if it was allowed when the finger came down, so allow it between touches.
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) noPull = false;
            if (action != MotionEvent.ACTION_DOWN) return false;
            // The page answers before a finger has moved far enough to count as a pull.
            noPull = true;
            if (feed.getScrollY() == 0)
                feed.evaluateJavascript("!!window.__socialCockpit&&window.__socialCockpit.canRefresh()", answer -> noPull = !"true".equals(answer));
            return false;
        });
        // Without a full height of its own, the page would think the screen has none, and X's layout would collapse.
        pull.addView(feed, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(pull, fill());
    }

    private static void tick(View view) {
        view.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK);
    }

    // ---- Loading ----

    private void addLoading() {
        loading = new LoadingView(this, this::reload);
        root.addView(loading, fill());
        showLoading();
    }

    private void reload() {
        showLoading();
        if (feed.getUrl() == null) feed.loadUrl(HOME);
        else feed.reload();
    }

    private void showLoading() {
        failed = false;
        loadingSince = SystemClock.uptimeMillis();
        moveButton(false);
        updateButton();
        matchPhoneTheme();
        loading.animate().cancel();
        loading.setAlpha(1);
        loading.setVisibility(View.VISIBLE);
        loading.loading();
        loading.removeCallbacks(look);
        loading.postDelayed(look, LOOK_EVERY_MS);
    }

    /** Asks the page whether there is something to see yet. X's page has no way to call the app. */
    private void look() {
        if (failed || loadingSince == 0) return;
        long started = loadingSince;
        feed.evaluateJavascript("window.__socialCockpit?window.__socialCockpit.look():''", answer -> {
            if (failed || started != loadingSince || isDestroyed()) return;
            boolean slow = SystemClock.uptimeMillis() - started > SLOW_AFTER_MS;
            // X may be showing a message of its own instead of posts, so do not cover it for long.
            if ("\"ready\"".equals(answer) || slow && "\"page\"".equals(answer)) {
                hideLoading();
                return;
            }
            if (slow) loading.say("X is taking a while to load.", true);
            loading.postDelayed(look, LOOK_EVERY_MS);
        });
    }

    private void hideLoading() {
        loadingSince = 0;
        updateButton();
        matchPhoneTheme();
        loading.animate().alpha(0).setDuration(180).withEndAction(() -> {
            loading.setVisibility(View.GONE);
            loadPanel();
        });
    }

    /** The filter starts before X's own code on every page load, already knowing your settings. */
    private void installFilter() {
        if (installed != null) installed.remove();
        installed = WebViewCompat.addDocumentStartJavaScript(
                feed, "window.__socialCockpitSettings=" + settings() + ";\n" + feedScript, X_PAGES);
    }

    /** Android stops the pages to save memory. Start over instead of crashing. Both can stop at once. */
    private boolean restart() {
        if (!restarting) {
            restarting = true;
            recreate();
        }
        return true;
    }

    private static boolean isX(Uri url) {
        String host = url.getHost();
        return "https".equals(url.getScheme()) && host != null
                && (host.equals("x.com") || host.endsWith(".x.com") || host.equals("twitter.com") || host.endsWith(".twitter.com"));
    }

    /** X's welcome page and the steps of signing in, where there is nothing to filter. */
    private static boolean isSignIn(Uri url) {
        String path = url.getPath();
        return path == null || path.isEmpty() || path.equals("/") || path.equals("/login")
                || path.startsWith("/i/flow/") || path.startsWith("/i/jf/onboarding");
    }

    private void openOutside(Uri url) {
        String scheme = url.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show();
        }
    }

    // ---- Windows X opens ----

    /** Apple's sign-in needs a window of its own that can answer X's page. Everything else goes where links go. */
    @SuppressLint("SetJavaScriptEnabled")
    private void openWindow(Message result) {
        closeSignIn();
        WebView window = new WebView(this);
        signIn = window;
        window.getSettings().setJavaScriptEnabled(true);
        window.getSettings().setDomStorageEnabled(true);
        window.getSettings().setAllowFileAccess(false);
        window.setVisibility(View.INVISIBLE);
        window.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (isAppleSignIn(url)) {
                    view.setVisibility(View.VISIBLE);
                    return false;
                }
                // Once Apple's page is showing, X's own pages finish the sign-in.
                if (view.getVisibility() == View.VISIBLE && isX(url)) return false;
                view.post(() -> closeWindow(view));
                if (isX(url)) feed.loadUrl(url.toString());
                else if ("accounts.google.com".equals(url.getHost()))
                    Toast.makeText(MainActivity.this, "Google sign-in doesn't work here. Use your X username and password.", Toast.LENGTH_LONG).show();
                else openOutside(url);
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return restart();
            }
        });
        window.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView view) {
                view.post(() -> closeWindow(view));
            }
        });
        root.addView(window, fill());
        ((WebView.WebViewTransport) result.obj).setWebView(window);
        result.sendToTarget();
    }

    private static boolean isAppleSignIn(Uri url) {
        return "https".equals(url.getScheme()) && "appleid.apple.com".equals(url.getHost())
                || isX(url) && "/i/apple_sign_in".equals(url.getPath());
    }

    private void closeSignIn() {
        if (signIn != null) closeWindow(signIn);
    }

    private void closeWindow(WebView window) {
        if (window != signIn) return;
        signIn = null;
        root.removeView(window);
        window.destroy();
    }

    // ---- Control panel ----

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void addPanel() {
        outside = new View(this);
        outside.setBackgroundColor(0x66000000);
        outside.setAlpha(0);
        outside.setContentDescription("Close filters");
        outside.setOnClickListener(v -> showPanel(false));
        root.addView(outside, fill());

        panel = new WebView(this);
        panel.getSettings().setJavaScriptEnabled(true);
        panel.getSettings().setAllowFileAccess(false);
        panel.setVerticalScrollBarEnabled(false);
        // Only the panel gets this, and it only ever shows the app's own page. X's page gets nothing.
        panel.addJavascriptInterface(new PanelBridge(), "Cockpit");
        panel.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return restart();
            }
        });
        sheet = new FrameLayout(this);
        sheet.setElevation(dp(12));
        sheet.setClipToOutline(true);
        sheet.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                int corner = dp(20); // the lower corners are past the edge, so only the upper ones show
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight() + corner, corner);
            }
        });
        sheet.setBackgroundColor(0xFF075A9E); // the top of the panel's sky, so the handle's strip is part of it
        FrameLayout.LayoutParams below = fill();
        below.topMargin = dp(24);
        sheet.addView(panel, below);
        addHandle();
        root.addView(sheet, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, 0, Gravity.BOTTOM));
        // Part of the feed stays in view, so you can see it change.
        root.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
            int height = (root.getHeight() - root.getPaddingTop() - root.getPaddingBottom()) * 3 / 4;
            if (sheet.getLayoutParams().height == height) return;
            sheet.getLayoutParams().height = height;
            sheet.post(sheet::requestLayout);
        });
        outside.setVisibility(View.GONE);
        sheet.setVisibility(View.GONE);
        matchPhoneTheme();
    }

    /** A strip along the top of the sheet. Pull it down, or tap it, to close. */
    @SuppressLint("ClickableViewAccessibility") // a tap still arrives as a click
    private void addHandle() {
        FrameLayout strip = new FrameLayout(this);
        strip.setContentDescription("Close filters");
        strip.setOnClickListener(v -> showPanel(false));
        View bar = new View(this);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(0xB3FFFFFF);
        shape.setCornerRadius(dp(2));
        bar.setBackground(shape);
        FrameLayout.LayoutParams middle = new FrameLayout.LayoutParams(dp(36), dp(4), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        middle.topMargin = dp(10);
        strip.addView(bar, middle);
        strip.setOnTouchListener(new View.OnTouchListener() {
            private float from;
            private float last;
            private boolean goingDown;

            @Override
            public boolean onTouch(View view, MotionEvent event) {
                float y = event.getRawY();
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        sheet.animate().cancel();
                        from = last = y;
                        goingDown = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        if (y != last) goingDown = y > last;
                        last = y;
                        float down = Math.max(0, y - from);
                        sheet.setTranslationY(down);
                        outside.setAlpha(1 - down / Math.max(1, sheet.getHeight()));
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (Math.abs(y - from) < dp(8)) view.performClick();
                        else showPanel(!(goingDown && y - from > dp(48)));
                        return true;
                    case MotionEvent.ACTION_CANCEL:
                        showPanel(true);
                        return true;
                    default:
                        return false;
                }
            }
        });
        sheet.addView(strip, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, dp(48), Gravity.TOP));
        // The sky is part of the handle too, but once it scrolls away there are switches in its place.
        panel.setOnScrollChangeListener((v, x, y, oldX, oldY) -> {
            int height = y > 0 ? dp(24) : dp(48);
            if (strip.getLayoutParams().height == height) return;
            strip.getLayoutParams().height = height;
            strip.requestLayout();
        });
    }

    /** Waits for the feed, which would otherwise have to share the phone's time with it. */
    private void loadPanel() {
        if (panelLoaded || isDestroyed()) return;
        panelLoaded = true;
        panel.loadUrl("file:///android_asset/panel.html");
    }

    private void addButton() {
        button = new ImageButton(this);
        button.setImageResource(R.drawable.logo);
        button.setBackgroundResource(R.drawable.round_button);
        button.setElevation(dp(4));
        button.setContentDescription("Filters. Hold to refresh the page.");
        button.setOnClickListener(v -> {
            tick(v);
            showPanel(true);
        });
        button.setOnLongClickListener(v -> {
            reload();
            return true;
        });
        // On the left, above X's own bar. X's button for a new post is on the right.
        FrameLayout.LayoutParams place = new FrameLayout.LayoutParams(dp(48), dp(48), Gravity.BOTTOM | Gravity.LEFT);
        place.setMargins(dp(16), 0, 0, dp(72));
        root.addView(button, place);
        updateButton();
    }

    private void showPanel(boolean open) {
        panelOpen = open;
        if (open) loadPanel();
        float height = Math.max(sheet.getHeight(), sheet.getLayoutParams().height);
        if (open) {
            if (sheet.getVisibility() != View.VISIBLE) sheet.setTranslationY(height);
            sheet.setVisibility(View.VISIBLE);
            outside.setVisibility(View.VISIBLE);
        }
        outside.animate().alpha(open ? 1 : 0).setDuration(open ? 260 : 200);
        sheet.animate().translationY(open ? 0 : height).setDuration(open ? 260 : 200)
                .setInterpolator(open ? new DecelerateInterpolator(2) : new AccelerateInterpolator())
                .withEndAction(() -> {
                    if (panelOpen) return;
                    sheet.setVisibility(View.GONE);
                    outside.setVisibility(View.GONE);
                });
        updateButton();
    }

    /** The button is there whenever the feed is all you see. */
    private void updateButton() {
        if (button == null) return;
        int next = panelOpen || video != null || loadingSince != 0 || signedOut || typing ? View.GONE : View.VISIBLE;
        if (button.getVisibility() == next) return;
        button.setVisibility(next);
        if (next != View.VISIBLE) return;
        button.setAlpha(0f);
        button.animate().alpha(1).setDuration(180);
    }

    private void moveButton(boolean away) {
        if (button == null) return;
        // A screen reader needs the button to stay where it is.
        if (getSystemService(AccessibilityManager.class).isTouchExplorationEnabled()) away = false;
        float place = away ? -dp(80) : 0;
        // Already there, or on its way.
        if (buttonAway == away) return;
        buttonAway = away;
        button.animate().translationX(place).setDuration(180);
    }

    /** The saved settings as JSON, or "null" before you change anything. */
    private String settings() {
        return saved.getString(SETTINGS, "null");
    }

    /** Whether X's dark mode uses the Dim colors. On until you turn it off, as in lib/settings.ts. */
    private boolean dim() {
        try {
            return new JSONObject(settings()).optBoolean("dim", true);
        } catch (JSONException e) {
            return true; // nothing saved yet
        }
    }

    private final class PanelBridge {
        @JavascriptInterface
        public String load() {
            return settings();
        }

        @JavascriptInterface
        public void save(String json) {
            String clean;
            try {
                clean = new JSONObject(json).toString();
            } catch (JSONException e) {
                return;
            }
            runOnUiThread(() -> {
                saved.edit().putString(SETTINGS, clean).apply();
                installFilter();
                matchPhoneTheme();
                feed.evaluateJavascript("window.__socialCockpit&&window.__socialCockpit.set(" + clean + ")", null);
            });
        }

        @JavascriptInterface
        public void count(int id) {
            runOnUiThread(() -> feed.evaluateJavascript(
                    "window.__socialCockpit?window.__socialCockpit.count():null",
                    answer -> panel.evaluateJavascript("socialCockpitReply(" + id + "," + answer + ")", null)));
        }

        @JavascriptInterface
        public boolean isOpen() {
            return panelOpen;
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }
    }

    // ---- The app itself ----

    private void keepClearOfSystemBars() {
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (video != null) {
                v.setPadding(0, 0, 0, 0);
                return insets;
            }
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                skyBehindStatusBar(bars.top);
                typing = insets.isVisible(WindowInsets.Type.ime());
                updateButton();
                return WindowInsets.CONSUMED;
            }
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            skyBehindStatusBar(insets.getSystemWindowInsetTop());
            return insets.consumeSystemWindowInsets();
        });
    }

    private void skyBehindStatusBar(int height) {
        FrameLayout.LayoutParams place = (FrameLayout.LayoutParams) loading.getLayoutParams();
        if (place.topMargin == -height) return;
        place.topMargin = -height;
        loading.setLayoutParams(place);
    }

    /** The areas behind the system bars follow the phone's light or dark theme, also when it changes. */
    @SuppressWarnings("deprecation") // Older versions need the older calls. Newer ones ignore the colors.
    private void matchPhoneTheme() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        boolean dim = dim();
        int background = getColor(dim ? R.color.background_dim : R.color.background);
        Window window = getWindow();
        root.setBackgroundColor(background);
        if (loading != null) loading.matchTheme(background);
        if (pull != null) pull.setProgressBackgroundColorSchemeColor(getColor(dim ? R.color.shape_dim : R.color.shape));
        // No white flash before a page draws.
        if (feed != null) feed.setBackgroundColor(background);
        if (panel != null) panel.setBackgroundColor(background);
        // The loading screen's sky reaches behind the status bar.
        boolean sky = loadingSince != 0;
        root.setClipToPadding(!sky);
        window.setStatusBarColor(sky ? LoadingView.SKY : background);
        window.setNavigationBarColor(background);
        if (Build.VERSION.SDK_INT >= 30) {
            int top = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
            int bottom = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            window.getInsetsController().setSystemBarsAppearance((dark || sky ? 0 : top) | (dark ? 0 : bottom), top | bottom);
        } else if (video == null) {
            window.getDecorView().setSystemUiVisibility(
                    (dark || sky ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR) | (dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR));
        }
    }

    @SuppressWarnings("deprecation")
    private void fullScreen(boolean on) {
        showPanel(false);
        updateButton();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (on) bars.hide(WindowInsets.Type.systemBars());
            else bars.show(WindowInsets.Type.systemBars());
        } else if (on) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        } else {
            matchPhoneTheme();
        }
        root.requestApplyInsets();
    }

    @Override
    public void onConfigurationChanged(Configuration changed) {
        super.onConfigurationChanged(changed);
        matchPhoneTheme();
    }

    private void closeVideo() {
        if (video == null) return;
        root.removeView(video);
        video = null;
        videoClosed.onCustomViewHidden();
        fullScreen(false);
    }

    @Override
    @SuppressWarnings("deprecation") // The manifest keeps this in use on newer Android versions.
    @SuppressLint("GestureBackNavigation")
    public void onBackPressed() {
        if (video != null) closeVideo();
        else if (signIn != null) closeSignIn();
        else if (panelOpen) showPanel(false);
        else if (feed.canGoBack()) feed.goBack();
        else moveTaskToBack(true);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILES || filesPicked == null) return;
        filesPicked.onReceiveValue(pickedFiles(result, data));
        filesPicked = null;
    }

    private static Uri[] pickedFiles(int result, Intent data) {
        if (result != RESULT_OK || data == null) return null;
        if (data.getClipData() == null) return WebChromeClient.FileChooserParams.parseResult(result, data);
        Uri[] all = new Uri[data.getClipData().getItemCount()];
        for (int i = 0; i < all.length; i++) all[i] = data.getClipData().getItemAt(i).getUri();
        return all;
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (feed != null && !restarting) feed.saveState(state); // a stopped page has nothing to save
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush(); // keeps you logged in
        if (feed != null) feed.onPause();
        if (panel != null) panel.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (feed != null) feed.onResume();
        if (panel != null) panel.onResume();
    }

    @Override
    protected void onDestroy() {
        closeSignIn();
        root.removeAllViews();
        if (feed != null) feed.destroy();
        if (panel != null) panel.destroy();
        super.onDestroy();
    }

    private static FrameLayout.LayoutParams fill() {
        return new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    private String readAsset(String name) throws IOException {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
