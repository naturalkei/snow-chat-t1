# snowbrim

[한국어](README.md)

Snow piles up on the top edge of an input, and a small snowman in earmuffs throws snowballs.

[Demo](https://naturalkei.github.io/snow-chat-t1/)

- No runtime dependencies, about 10 KB gzipped.
- Never blocks clicks or typing on your page.
- Follows the operating system's reduced motion setting.
- Snow and snowman are drawn in code, with no image files.

## Installation

The package isn't on npm yet. Clone the repository and build it.

```bash
git clone https://github.com/naturalkei/snow-chat-t1
cd snow-chat-t1
npm ci
npm run build
```

## Usage

```html
<script src="snowbrim.global.js"></script>
<script>
  const snow = snowbrim('#composer', { rememberKey: 'snow' })
</script>
```

Type to kick up snow above the caret. Click an empty spot and the snowman throws at it. Hold the mouse button to charge a longer throw: charging starts at 0.3 seconds and peaks at 1.5 seconds. A snowball digs into the pile where it lands and scatters the snow, which falls and piles up again. Steep piles collapse. Drag snow off the pile to throw it, and hit the snowman three times within seven seconds to knock it down.

For options, methods, and events, see the tables in the [Korean README](README.md#옵션) or the types in [`src/options.ts`](src/options.ts).

## License

[MIT](LICENSE)
