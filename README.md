# Last Sip

The mouthful of tea left in a cup can ruin the paper under it in a shared bin. Last Sip lets you watch that happen in a physics bin, trace any stain back to the cup (or the rain) that made it, replay the same bin with that one thing changed, and then find the cheapest fix for a real canteen, office or tea stall. It speaks English and Bangla, shows money in 52 currencies, and works offline.

![The bin](docs/screens/1-bin.png)

## Run it

Open `index.html` in a browser. That is all. It is one file with the fonts, styles and code inside it, so it works offline and needs no server.

To put it online, push this folder to GitHub and turn on GitHub Pages for the main branch. Served over the web, it also installs as an app and keeps working with no connection after the first visit.

## What you can do

Everything below works offline.

**The bin.** Rubbish falls into a bin seen from the side. Paper folds, cups tip, tea pours and soaks into whatever it touches. Drag anything, throw things in from the tray, and turn what you hold with the mouse wheel or Q and E. The big number is what the paper would still sell for, and the bar under it is the share of paper that is still dry.

**Rain.** Let a drizzle, a shower or a downpour fall into the open bin. An open bin 40 cm across catches 160 ml for every mm of rain. Rain is traced like any cup, and "Same bin, with a lid on" replays the bin without it.

**Trace a stain.** Tap a stain to see where its liquid came from, gram by gram. Tap a cup to see what it spoiled.

**Replay it.** Every throw and drag is logged. Replaying the log with only one thing changed shows both results side by side. Hold the button to flip between them.

**Weigh it.** On collection day the paper is sorted into what sells and what is too wet. The slip says what you get and which spill cost you most. Save or share it as a picture.

**Find the fix.** Pick a place, or your own bin, set the numbers, and every option runs on the same twelve days of rubbish: changing nothing, a bucket to pour cups into, a box just for paper, a second bin for cups and food, emptying twice as often, and, when it rains, a lid. Each option gets a 95% interval and a payback time. Fix costs can be changed. The result can be shared, downloaded as a CSV, or turned into a poster.

**Take action.** What a year of dry paper adds up to (money, paper, trees, water, landfill), a printable A4 poster for the bin in 12 languages with a QR code, a history of the bins you have weighed, and your buyer's number with a ready message.

**Field kit.** Measure what people really leave in their cups, dip a strip of your own paper, and log a week before and a week after a fix. The numbers can feed straight back into the bin and the comparison.

**Settings.** English or Bangla, 52 currencies (guessed from the device clock, changeable), your buyer's price, metric or US units, and a day or night theme.

### With a connection

The Live page adds four extras. Each one waits for a tap, and a location is rounded to about 1 km before it is sent.

* **Bin weather.** Today's rain from Open-Meteo, as the water an open bin would catch. One tap rains it on your bin, or puts it in the comparison.
* **Who takes paper near you.** Recycling points and scrap dealers from OpenStreetMap, on a small radar and a list, with map and call links. Save one as your buyer.
* **What is in your bin?** A photo is checked on your own device with COCO-SSD in TensorFlow.js. It counts cups, bottles, fruit and books, and you correct the rest. The photo is never uploaded. Counting by hand works offline.
* **Today's exchange rates**, so converted prices stay current. These also update by themselves once a day.

## How it works

The full explanation, every number used and its source, and what the model does not do are on the Method page inside the app. In short:

* Solids are particles solved with position based dynamics (8 substeps a frame). Sheets are folding chains, containers keep their shape, and cardboard goes soft when wet.
* Liquid uses double density relaxation (Clavet, Beaudoin and Poulin, 2005). Rain is more of the same liquid, from one more named source.
* Water moves between touching paper by capillary flow, limited so it is never created or lost. Every gram keeps a record of where it came from.
* The whole simulation is deterministic, so a logged bin replays exactly.
* Fixes are compared on common random numbers, with paired differences and a bootstrap interval.
* Drawing adapts to the device: paper is painted only where it is, a still bin is redrawn less often, and slow screens use fewer pixels.

## Tests

```
npm test
```

31 tests check that liquid (rain included) is conserved to 1e-6 g, that a replayed log rebuilds the bin bit for bit, that the counterfactuals change only one thing, that nothing passes through the walls, that blame adds up to the loss, that the comparison is repeatable, that money and units are formatted correctly, that every word exists in English and Bangla, and that data from the online services is read safely. Node 18 or newer, no packages needed.

```
npm run test:browser
```

Opens every page on a laptop and a phone size with Playwright, fakes the online services, and checks rain, weighing, replay, settings, the Live page, the poster and offline use.

## Build

```
npm run build
```

This rebuilds `index.html` and `sw.js` from `src/`. To add a link to the code in the footer:

```
node tools/build.cjs --source https://github.com/YOUR-NAME/last-sip
```

## Files

```
index.html             the app, ready to open
sw.js                  keeps the app working offline when served online
manifest.webmanifest   lets phones install it as an app
src/sim/               physics, liquid, rain, soaking, replay, the books, the comparison
src/render/            drawing: the blue ground, objects, stains
src/ui/                the views, settings, poster, worker
src/intl/              languages, money and units
src/net/               the online extras
src/audio/             synthesised sound, no audio files
tests/                 automated tests
tools/                 build, demo video, screenshots
media/                 the demo video
docs/screens/          screenshots
```

## Credits

Typeset in [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), with Bangla in Noto Sans Bengali. Both are under the SIL Open Font License, and their licences are in `assets/fonts`. QR codes by [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT). Weather by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. [Rates By Exchange Rate API](https://www.exchangerate-api.com). Photo recognition by [TensorFlow.js](https://www.tensorflow.org/js) and COCO-SSD (Apache 2.0). Paper rules of thumb from the US EPA.

## Note on tools

The idea, the simulation logic, the choice of datasets and the design of "Last sip" are my own. I used an AI coding assistant (Claude) to help write the code from my specifications. No AI runs inside the app: every calculation happens in your browser, using the formulas and public datasets documented on the Method page.

## Licence

MIT. See `LICENSE`.
