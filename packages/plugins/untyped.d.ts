// Third-party extensions that ship no type declarations. Each entry (the import plugins.ts uses) default-exports a Pi
// extension factory.
declare module 'pi-web-access/dist/index.js' {
  import type { ExtensionFactory } from '@earendil-works/pi-coding-agent';

  const factory: ExtensionFactory;
  export default factory;
}
