export default defineBackground(() => {
  void browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
  // Versions before 0.2 saved accounts and hidden posts. Nothing uses that now, so clear it.
  browser.runtime.onInstalled.addListener(() => void indexedDB.deleteDatabase('feed-cockpit'));
});
