import { defineConfig } from 'wxt';
import preact from '@preact/preset-vite';

export default defineConfig({
  vite: () => ({ plugins: [preact()] }),
  manifest: {
    name: 'Social Cockpit',
    description: 'A browser-only control panel for Twitter (X). Filter your feed by followers, following and likes, and hide ads. No API key needed.',
    permissions: ['storage'],
    minimum_chrome_version: '123',
    action: { default_title: 'Open Social Cockpit' },
  },
});
