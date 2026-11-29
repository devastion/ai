export type WirePart = {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { name: string; args: Record<string, unknown>; id?: string };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
    parts?: WirePart[];
    id?: string;
  };
  inlineData?: { mimeType: string; data: string };
};

export type WireContent = { role: 'user' | 'model'; parts: WirePart[] };
