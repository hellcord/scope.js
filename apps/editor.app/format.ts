import { format } from 'prettier/standalone'
import estree from 'prettier/plugins/estree'
import babel from 'prettier/plugins/babel'
import typescript from 'prettier/plugins/typescript'
import postcss from 'prettier/plugins/postcss'
import html from 'prettier/plugins/html'

export function pretty(text: string, parser: string, tabWidth: number, useTabs: boolean) {
  return format(text, {
    parser,
    plugins: [estree, babel, typescript, postcss, html],
    tabWidth,
    useTabs,
    singleQuote: true,
    semi: false,
    printWidth: 100,
    endOfLine: 'auto',
  })
}
