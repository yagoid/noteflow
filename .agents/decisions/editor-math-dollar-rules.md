# Fórmulas: reglas del dólar y escape contextual

## Decisión

`$…$` solo es fórmula con condiciones de vecindad estrictas (letras latinas, dígitos, `_`, `$`, `{` y `(`),
cierra en el primer dólar sin buscar otro, y `\$` solo es un escape cuando ese dólar abriría una fórmula.
Cuando la vecindad impide leer una fórmula del editor, se escribe en la forma `` $`…`$ `` de GitHub.

## Motivo

Las notas existentes están llenas de dólares que no son fórmulas: precios, shell, PowerShell, PHP, rutas de
Windows. Ninguna debe cambiar de aspecto ni perder un carácter al abrirse, y menos en una nota vinculada, que
es un fichero del proyecto del usuario. Ante la duda gana el texto: una fórmula que no se reconoce se ve como
su fuente y se arregla con un espacio; un precio convertido en fórmula parece un fallo de la nota.

Con `$` entre los caracteres que una barra escapa siempre, `C:\$Recycle.Bin`, `\\server\c$` y `$dir\$file`
perderían la barra al abrir y guardar.

## Descartado

- **Reglas de Pandoc** (espacio interior y dígito tras el cierre): leen `$HOME/$USER` y `$foo$bar` como
  fórmula.
- **Letras de cualquier alfabeto como bloqueo:** en chino y japonés no hay espacio alrededor de la fórmula.
- **Seguir buscando otro cierre** cuando el primero no vale: una línea con varios precios acaba emparejando
  alguno.
- **Leer `\(…\)` y `\[…\]` en una nota:** ni Obsidian ni GitHub los leen, y `\[` ya es un corchete escapado.
  Solo se convierten al pegar.
- **Delimitador propio de NoteFlow:** la nota dejaría de verse bien en Obsidian y GitHub.
