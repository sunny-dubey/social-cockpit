package app.socialcockpit;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.FrameLayout;
import android.widget.TextView;

/** Covers the feed until there is something to see: the panel's sky with its birds, and what went wrong if anything did. */
final class LoadingView extends FrameLayout {
    static final int SKY = 0xFF075A9E; // the top of the sky
    private static final float SKY_PART = 0.58f; // of the height. Words go below it.

    private final Sky sky;
    private final LinearLayout message;
    private final TextView text;

    LoadingView(Context context, Runnable retry) {
        super(context);
        setClickable(true); // so taps do not reach the page behind it
        sky = new Sky(context);
        addView(sky, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        message = new LinearLayout(context);
        message.setOrientation(LinearLayout.VERTICAL);
        message.setGravity(Gravity.CENTER_HORIZONTAL);
        message.setPadding(dp(32), dp(24), dp(32), dp(24));
        text = new TextView(context);
        text.setTextSize(16);
        text.setGravity(Gravity.CENTER);
        text.setAccessibilityLiveRegion(ACCESSIBILITY_LIVE_REGION_POLITE);
        message.addView(text);
        Button again = new Button(context, null, 0, android.R.style.Widget_Material_Button_Borderless_Colored);
        again.setText("Try again");
        again.setAllCaps(false);
        again.setTextSize(16);
        again.setMinHeight(dp(48));
        again.setOnClickListener(v -> retry.run());
        message.addView(again, new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        addView(message, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        matchTheme();
        loading();
    }

    void loading() {
        sky.fly(true);
        message.setVisibility(GONE);
        setContentDescription("Loading X");
    }

    /** The birds keep flying while there is still something to wait for. */
    void say(String words, boolean waiting) {
        sky.fly(waiting);
        message.setVisibility(VISIBLE);
        setContentDescription(null);
        text.setText(words);
    }

    /** Colors come from the phone's light or dark theme, which can change while this is showing. */
    void matchTheme() {
        setBackgroundColor(getContext().getColor(R.color.background));
        text.setTextColor(getContext().getColor(R.color.words));
        sky.far = getContext().getColor(R.color.clouds);
        sky.near = getContext().getColor(R.color.background);
        sky.invalidate();
    }

    @Override
    protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        message.setTranslationY(height * SKY_PART);
    }

    private int dp(int size) {
        return Math.round(size * getResources().getDisplayMetrics().density);
    }

    /** The same sky, clouds and birds as at the top of the panel. It only moves while it can be seen. */
    private static final class Sky extends View {
        private static final int BIRDS = 26;
        private static final float WIDTH = 360; // the drawing's own units, as in the panel
        private static final float[][] FAR = {{40, 4, 42}, {104, -4, 50}, {176, 12, 46}, {252, -6, 56}, {330, 2, 48}};
        private static final float[][] NEAR = {{6, 14, 42}, {72, 20, 44}, {142, 16, 40}, {214, 22, 48}, {292, 18, 44}, {356, 16, 44}};
        int far;
        int near;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint air = new Paint();
        private final Path bird = new Path();
        private final ValueAnimator clock = ValueAnimator.ofFloat(0, 1);
        private boolean flying = true;
        private boolean seen;

        Sky(Context context) {
            super(context);
            bird.moveTo(-12, -3);
            bird.quadTo(-5, -9, 0, 0);
            bird.quadTo(5, -9, 12, -3);
            bird.quadTo(5, -4, 0, 4);
            bird.quadTo(-5, -4, -12, -3);
            bird.close();
            clock.setDuration(12_000); // every bird flaps a whole number of times, so it repeats without a jump
            clock.setInterpolator(null);
            clock.setRepeatCount(ValueAnimator.INFINITE);
            clock.addUpdateListener(c -> invalidate());
        }

        void fly(boolean on) {
            flying = on;
            run();
            invalidate();
        }

        @Override
        public void onVisibilityAggregated(boolean visible) {
            super.onVisibilityAggregated(visible);
            seen = visible;
            run();
        }

        private void run() {
            // With animations turned off on the phone, the birds just stay still.
            boolean on = seen && flying && ValueAnimator.areAnimatorsEnabled();
            if (on && !clock.isStarted()) clock.start();
            else if (!on) clock.cancel();
        }

        @Override
        protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
            air.setShader(new LinearGradient(0, 0, 0, height * SKY_PART, SKY, 0xFF1D9BF0, Shader.TileMode.CLAMP));
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float unit = getWidth() / WIDTH;
            int end = Math.round(getHeight() * SKY_PART);
            float bottom = end / unit;
            canvas.save();
            canvas.clipRect(0, 0, getWidth(), end);
            canvas.drawRect(0, 0, getWidth(), end, air);
            canvas.scale(unit, unit);
            clouds(canvas, FAR, far, bottom);
            paint.setColor(flying ? 0xFFFFFFFF : 0x8004345C);
            float time = (float) clock.getAnimatedValue();
            for (int i = 1; i <= BIRDS; i++) {
                double turn = 2 * Math.PI * (time * (7 + i % 3) + part(i * 0.37f));
                float lift = (float) Math.sin(turn);
                float size = 0.55f + part(i * 0.414f) * 0.75f;
                canvas.save();
                canvas.translate(16 + part(i * 0.618f) * 328, bottom * (0.28f + part(i * 0.7549f) * 0.5f) + lift * 3);
                canvas.scale(size, size * (0.85f - lift * 0.3f));
                canvas.drawPath(bird, paint);
                canvas.restore();
            }
            clouds(canvas, NEAR, near, bottom);
            canvas.restore();
        }

        private void clouds(Canvas canvas, float[][] all, int color, float bottom) {
            paint.setColor(color);
            for (float[] cloud : all) canvas.drawCircle(cloud[0], bottom + cloud[1], cloud[2], paint);
        }

        private static float part(float n) {
            return n - (float) Math.floor(n);
        }
    }
}
