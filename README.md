# Hazrat Umar (RA) ka bayan

Ek chhoti si web app: Hazrat Umar radiyallahu ta'ala anhu ka bayan sunein, Urdu text saath saath dekhein, aur har bab ke baad chhota quiz dein.

## Kya hai is mein

- 13 bab ka safar (timeline), har bab par tap karke wahan se sunna shuru karein
- Audio player: 15 second aage/peechhe, speed (0.75x to 1.5x), neend ka timer
- Urdu text lafz-ba-lafz roshan hota hai; poora text bhi dekh sakte hain
- Har bab ke baad 2 sawal ka quiz
- Progress is phone mein mehfooz rehta hai
- Audio ek dafa save karke internet ke baghair bhi sun sakte hain

## Chalane ke liye

Repo ko GitHub Pages par publish karein (branch main, root folder). Page ko kisi bhi browser mein kholein.

## Folder

- `index.html`, `css/style.css`, `js/app.js`: app
- `data/chapters.json`, `data/lines.json`: bab, text aur lafz ka waqt
- `audio/umar-bayan.mp3`: sunne ki file (mono, 32 kbps)
- `fonts/`: Nastaliq font (SIL Open Font License, dekhein `fonts/OFL-NotoNastaliqUrdu.txt`)
- `sw.js`, `manifest.json`, `icon.svg`: offline aur home screen ke liye
