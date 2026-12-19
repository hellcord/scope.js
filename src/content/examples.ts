export const examples = {
  'index.html': `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>Счётчик монет</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <img src="coin.svg" alt="Монета">
  <output id="count">0</output>
  <button id="collect">Собрать</button>
  <script src="main.js"></script>
</body>
</html>`,
  'style.css': `body {
  margin: 0;
  height: 100vh;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 5vh;
  background: #433686 url(sky.png) center / cover;
  image-rendering: pixelated;
  font-family: Pixel, monospace;
}
img { height: min(27vh, 118px); }
output {
  font-size: min(12vh, 48px);
  color: white;
  text-shadow: 0 4px #39236c, 3px 4px #39236c;
}
button {
  cursor: pointer;
  font: min(4vh, 16px) Pixel, monospace;
  color: #431e37;
  background: #ffda44;
  padding: 1.05em 1.55em;
  border: 0;
  box-shadow: inset 0 4px #fff594,
    inset 0 -5px #ed8f25, 0 0 0 3px #371a48,
    0 4px 0 3px #371a48;
}
button:hover { background: #ffeb68; }
button:active { transform: translateY(3px); }`,
  'main.js': `const button = document.querySelector('#collect')
const count = document.querySelector('#count')

let coins = 0

function collectCoin() {
  coins += 1
  count.value = coins

  console.log('Монеты:', coins)
}

button.addEventListener('click', collectCoin)

console.log('Игра запущена!')
console.log('Монеты:', coins)
`,
  'examples/views.html': `<!doctype html>
<html lang="ru">
<title>Просмотры</title>
<style>
  body { margin: 0; height: 100vh; display: grid; place-content: center; text-align:center;
    font: 600 20px system-ui; color:#232033; background:radial-gradient(#dfdbd3 1px,#f4f1ea 1.5px) center/20px 20px }
  output { font-size: 30vh }
  button { border:0; border-radius:12px; padding:12px 28px; background:#ef5426; box-shadow:0 4px #ac341e;
    color:white; font: 700 20px system-ui; cursor:pointer }
</style>
<label for="count">Просмотры</label>
<output id="count">0</output>
<button id="increment">▶ Смотреть</button>
<script src="views.js"></script>
</html>`,
  'examples/views.js': `const button = document.querySelector('#increment')
const count = document.querySelector('#count')

button.addEventListener('click', () => {
  count.value = Number(count.value) + 1
  console.log(count.value)
})`,
  'examples/server.cjs': `const http = require('node:http')

const server = http.createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  response.end('<title>Node.js</title><h1>Привет из Node.js!</h1>')
})

server.listen(3000, '127.0.0.1', () => {
  console.log('http://localhost:3000')
})
`,
  'examples/types.js': `const text = process.argv[2] ?? "9"
console.log(typeof text, text + 1)
console.log(Number(text + 1), Number(text) + 1)`,
  'examples/block.js': `{ name: "HellCord" }

console.log({ name: "HellCord" })`,
}
