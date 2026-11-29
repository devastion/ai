/** Mutable facts shared by the provider and the `/antigravity` command. */
export class State {
  private blocked = false;
  private checkedAt: number | undefined;
  private project: string | undefined;

  /** True after a terms of service rejection; requests then fail without a network call. */
  public get tosBlocked(): boolean {
    return this.blocked;
  }

  public blockTos(): void {
    this.blocked = true;
  }

  public clearTosBlock(): void {
    this.blocked = false;
  }

  /** When the model list was last checked, from pi's stored catalog or this process. */
  public get catalogCheckedAt(): number | undefined {
    return this.checkedAt;
  }

  public markCatalogChecked(at: number | undefined): void {
    this.checkedAt = at;
  }

  /** A project found by discovery, kept for the process so it is not discovered per request. */
  public get discoveredProject(): string | undefined {
    return this.project;
  }

  public rememberProject(project: string): void {
    this.project = project;
  }
}

export function createState(): State {
  return new State();
}
