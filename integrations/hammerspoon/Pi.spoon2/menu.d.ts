// Generated from init.ts by scripts/build.ts: do not edit.
interface MenuActions {
    focus: (id: string) => void;
    reload: () => void;
    isBusy: () => boolean;
}
export declare function createMenu(menuActions: MenuActions): void;
export declare function destroyMenu(): void;
export declare function renderMenu(): void;
export {};
