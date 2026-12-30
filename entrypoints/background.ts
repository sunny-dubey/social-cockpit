import { hasAgreed, onAgreed } from '../lib/settings';

export default defineBackground(() => {
  void browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });
  // A mark on the icon until you have agreed, because nothing is filtered before that.
  void hasAgreed().then((agreed) => {
    void browser.action.setBadgeText({ text: agreed ? '' : '!' });
    if (!agreed) onAgreed(() => void browser.action.setBadgeText({ text: '' }));
  });
  // Versions before 0.2 saved accounts and hidden posts. Nothing uses that now, so clear it.
  browser.runtime.onInstalled.addListener(() => void indexedDB.deleteDatabase('feed-cockpit'));
});
