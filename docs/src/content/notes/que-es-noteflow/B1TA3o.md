# CLI y skill

NoteFlow trae un CLI sin dependencias que lee y escribe las mismas notas que la app: por SSH, en un servidor, en una tarea de cron o desde un script.

```bash
noteflow add "revisar el deploy de mañana"   # a la nota del día
noteflow read "Mi proyecto" Comandos         # una sección, tal cual
noteflow list                                # todas las notas
```

## La skill para agentes

Con la skill, cualquier agente de código sabe usar NoteFlow: leer el contexto de un proyecto, apuntar lo que ha hecho o crear notas nuevas.

```bash
npx skills add yagoid/noteflow/cli/noteflow-cli
```

Es lo que hace posible que las tareas con agentes funcionen con cualquier agente: el agente informa de su progreso y entrega su informe con el propio CLI.