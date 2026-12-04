/**
 * Type shim for CSS modules so both tsconfig.json (before the first build generates temp/sass-ts)
 * and tsconfig.test.json compile. When the SPFx build has generated typings, those take precedence.
 */
declare module '*.module.scss' {
  const styles: { [className: string]: string };
  export default styles;
}
