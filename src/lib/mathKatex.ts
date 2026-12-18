// KaTeX with its stylesheet and the chemistry extension (`\ce`), as one lazy chunk:
// only mathRender.ts may import this, with `import()`.
import katex from 'katex'
import 'katex/contrib/mhchem'
import 'katex/dist/katex.min.css'

export default katex
