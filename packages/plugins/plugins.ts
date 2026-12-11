import type { InlineExtension } from '@earendil-works/pi-coding-agent';
// @extensions:imports
import helloWorld from '@devastion/hello-world';

const plugins: Array<InlineExtension> = [
  // @extensions:list
  { name: 'hello-world', factory: helloWorld },
];

export default plugins;
