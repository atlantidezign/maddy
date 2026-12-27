---
title: "Demo *quoted*"
tags: [a, b]
---

# Heading with **bold** and `code`

Setext heading
--------------

<!-- a comment with **stars** -->

Paragraph with *emphasis*, __strong__, ~~strike~~, a [link](docs/other.md#part "Title"), a [ref link][r1] and ![alt](assets/a%20b.png).
Hard break with two spaces  
next line.

[r1]: https://example.com

<table>
  <tr><td><img src="assets/in-table.png" width="50%"> **not bold**</td></tr>
</table>

<div align="center">
  <b>raw html</b> with *stars*
</div>

> quote with **bold**
> second line

* item one
* item two
    * nested four spaces

+ plus list

1) first
2) second

- [ ] task open
- [x] task done

| a | b |
|:--|--:|
| **x** | `y` |

```mermaid
graph TD; A-->B
```

```js
const s = "**not bold**"
```

$$
E = mc^2
$$

Inline math $a^2 + b^2$ and a footnote[^1].

[^1]: The note.

***

Final line with \* escaped star
