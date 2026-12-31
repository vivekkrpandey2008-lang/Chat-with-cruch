The website serves ui-kit.js directly. To rebuild from the repository root in a clean checkout with Node and Git installed, run the following in Bash.

```bash
set -e
work=$(mktemp -d)
git clone https://github.com/bilalgursen/liquid-glass.git "$work/source"
git -C "$work/source" checkout 64e81488d06060c6e5d3a4625a25d8fcf31afc0b
cp -r "$work/source/src/components/liquid-glass" "$work/"
cp design/adapter.jsx "$work/"
npm install --prefix "$work" esbuild@0.28.2 react@19.3.1 react-dom@19.3.1
"$work/node_modules/.bin/esbuild" "$work/adapter.jsx" --bundle --minify --jsx=automatic --legal-comments=inline --outfile="$work/out.js"
(echo '/*!'; cat "$work/source/LICENSE"; echo '*/'; cat "$work/out.js") > ui-kit.js
```
