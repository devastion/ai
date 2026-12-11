import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import { enhanceAppWithTabs } from 'vitepress-plugin-tabs/client';
import 'virtual:group-icons.css';
import EvalTrend from './EvalTrend.vue';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('EvalTrend', EvalTrend);
    enhanceAppWithTabs(app);
  },
} satisfies Theme;
