// Vitest `?raw` imports load controlled HTML fixtures as text in tests.
declare module '*?raw' {
  const content: string;

  export default content;
}
