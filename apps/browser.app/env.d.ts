declare const __DEVTOOLS__: string
declare module 'virtual:scope-agent' {
  const agent: string
  export default agent
}
interface Window {
  find(value: string, caseSensitive: boolean, backwards: boolean, wrap: boolean): boolean
}
interface HTMLIFrameElement {
  credentialless: boolean
}
