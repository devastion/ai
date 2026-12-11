import DefaultTheme from 'vitepress/theme';
import type { Theme } from 'vitepress';
import EvalTrend from './EvalTrend.vue';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('EvalTrend', EvalTrend);
  },
} satisfies Theme;
