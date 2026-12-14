# Commands

## Development

Start the site locally (it opens at http://localhost:4321):

```bash
npm run dev
```

Build and see the result just as it will be published:

```bash
npm run build && npm run preview
```

## Checks

Run the tests and the linter before pushing changes:

```bash
npm test && npm run lint
```

Check that there are no broken links in the built site:

```bash
npx linkinator dist --recurse
```

## Images

Convert the new photos the restaurant sends to WebP:

```bash
npx sharp-cli -i fotos/*.jpg -o public/img/ -f webp -q 80
```

## Publish

Deploy to production from the main branch:

```bash
git push origin main
```

Deploy a preview without touching production:

```bash
npx netlify deploy --dir=dist
```
