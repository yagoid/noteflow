# Documentation

## Decisions

| Decision | Reason | Date |
|---|---|---|
| Static site with Astro | Loads fast and there's no server to maintain; the restaurant only changes the menu | 2026-11-04 |
| Reservations by email, no reservation system | Fewer than twenty reservations a week; a paid system isn't worth it yet | 2026-11-06 |
| Menu in a JSON file | The restaurant changes it every season, and this way it can be edited without touching the design | 2026-11-12 |
| Photos in WebP | The gallery weighed 9 MB in JPG; in WebP, 2 MB | 2026-11-20 |

## Where everything lives

| What | Where |
|---|---|
| Code | Private repository on GitHub, main branch |
| Deployment | Netlify: every push to main publishes the site |
| Domain | At the registrar, auto-renewal in March |
| Reservations email | The restaurant's account; reservations arrive with the subject "Web reservation" |
| Keys and passwords | In the password manager, "La Brasa" folder. Never in this note |

## Coming back to the project

1. Read To do and the end of the Log.
2. Start the site with the first command in Commands.
3. Check Bugs before touching anything.
