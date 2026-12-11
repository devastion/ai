// The bundled definitions are imported with `with { type: 'file' }`: the compiled binary embeds each file and the import
// is a path `fs` can read (the build does not copy files that are read next to the source).
declare module '*.md' {
  const path: string;
  export default path;
}
