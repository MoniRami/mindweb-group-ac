# MindWeb

**Open the app: https://monirami.github.io/mindweb-group-ac/**

MindWeb is a mind map you can stand in. Notes surround you in a 3D scene, and you look around, walk, and add, connect and move ideas with a mouse or with the controllers of a VR headset.

It is the prototype of Group AC for an HCI course, built with JavaScript, [A-Frame](https://aframe.io) 1.8 and [Vite](https://vite.dev). It is based on the course example [hci-intro-a-frame](https://github.com/HCI-TUB/hci-intro-a-frame).

## Run it

You need Node.js 20.19 or newer (22.12 or newer for version 22).

```bash
git clone https://github.com/MoniRami/mindweb-group-ac.git
cd mindweb-group-ac
npm install
npm run dev
```

Open the printed `https://localhost:5173` URL and accept the certificate warning. WebXR needs HTTPS, so the development server uses a self-signed certificate.

## Use it

After **Start App**, MindWeb explains AI suggestions, the microphone and your data, and offers a short demo. Open both again with **Demo & privacy**, or with **?** in the menu inside the scene. The demo describes the controls of a headset. On a desktop, use the matching controls below.

| Action              | Desktop                               | Headset                                   |
| ------------------- | ------------------------------------- | ----------------------------------------- |
| Look around         | Drag with the mouse                   | Turn your head or body                    |
| Walk                | WASD or arrow keys                    | Left thumbstick, or take a step           |
| Select and click    | Click                                 | Point and pull the trigger                |
| Move a note         | Drag a note that is not connected yet | Hold grip while pointing at the note      |
| Open the tools      | **Menu +**                            | **Menu +**, slightly down and to the left |
| Write or say a note | **New note** or **Speak**             | **New note** or **Speak**                 |
| Change a note       | Double click, or **Edit**             | **Edit**                                  |
| Delete a note       | **Delete**, **Undo** brings it back   | **Delete**                                |

Other tools in the menu:

- **Connect** links the selected note to the next one you choose.
- **Color** and **Priority** style the selected note.
- **AI ideas** shows a suggestion for the selected note. Add it, or skip to the next. Turn suggestions off with **?**.
- **Summary** gives an overview of the map: its size, the most developed topic, priorities and a next step. **Get ideas** continues with the topic that needs them most.
- **Follow me** takes the map along while you walk. It does not turn with you.
- **Bring here** places the map in front of you. **Adjust** changes its size, height and heading.

### Good to know

- Notes stay in the browser tab and are lost when you close or reload it.
- Suggestions come from a prepared collection in `src/utils/ai-ideas.js` and are matched to a note by topic. The AI summary is simulated too: `src/utils/map-summary.js` fills prepared sentences with the notes on the map. The app makes no live request to an AI service.
- Voice input uses the speech recognition of the browser, which may send the recording to its provider. Where it is missing, **Speak** opens the headset's keyboard. Tap its microphone key, speak and select **Done**.

## Try it on a Meta Quest

1. **GitHub Pages:** `.github/workflows/pages.yml` publishes the app. Enable _Settings → Pages → Source: GitHub Actions_, push to `main` and open https://monirami.github.io/mindweb-group-ac/ on the Quest. The page is public.
2. **USB:** enable developer mode on the Quest, install `adb`, plug in, run `npm run quest:usb`, then open `https://localhost:5173` on the Quest.
3. **Same Wi-Fi:** `npm run dev`, open the printed `https://<laptop-ip>:5173` in Quest Browser, then _Advanced → Proceed_. University Wi-Fi often blocks this. If the server runs in WSL, the printed address is usually not reachable from other devices. Run it in Windows instead.

Choose **Start demo** to begin directly in AR with your real room around the map, or in VR if the headset has no passthrough AR. You can also start either mode with the **AR** and **VR** buttons in the menu. AR needs a headset with passthrough, such as Quest 3 and 3S. To switch inside a headset, open the menu and choose **Switch to AR** or **Switch to VR**.

## URL parameters

Add these to the address of the map, for example `/mindweb/?demo=1`.

| Parameter     | Effect                                                                |
| ------------- | --------------------------------------------------------------------- |
| `?demo=1`     | Show the introduction even if it has been seen before                 |
| `?input=gaze` | Select by looking at something for 1.2 s instead of mouse/controllers |
| `?debug=1`    | Show the event log in the scene                                       |

## Tests

```bash
npx playwright install chromium   # once
npm test
```

The tests build the app, run the main workflows in Chromium and save screenshots to `test-results/`, which Git ignores. The headset is only simulated, so check changes to VR on a real device as well.

## Our own work

The MindWeb logo was designed by Group AC itself.

Group AC designed and wrote the first version without AI tools, based on the 3D example from the course. It had a welcome card, an AI summary, a wrist menu and a tutorial with four steps. It is kept at `/first-version/` and linked from the landing page. Comments in `first-version/index.html` and in the components we changed show which parts are our own.

![First version with welcome card, tutorial, wrist menu and AI summary](docs/first-version.png)

## Use of AI tools

We used AI tools, and most of the current code was written by them. [AI.txt](AI.txt) is our full AI declaration: tools and dates, the files each tool created or changed, our approach, and what we did and checked ourselves.

| Tool                    | Date                   | Used for                                                                                                       |
| ----------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| OpenAI Codex            | 2026-12-13, 2026-12-16 | First version of the mind map, switch between AR and VR, fix for the headset's keyboard                        |
| Claude Code (Anthropic) | 2026-12-15, 2026-12-16 | Design and layout in code, menu, introduction and demo, voice input, suggestions, summary, tests and documents |

## Project structure

```
index.html              landing page
first-version/          our first version, with its entry point src/first-version.js
mindweb/index.html      the map: scene, introduction and demo
src/mindweb.js          entry point: imports A-Frame, then the components
src/mindweb.css         styles of the page around the scene
src/intro.js            introduction and demo, on the page and in a headset
src/xr-mode.js          starts AR and VR and switches between them
src/components/
  spatial-mind-map.js   notes, links, layout and the menu in the scene
  guide-panel.js        text panel for the introduction and demo in a headset
  skyline.js            ground and city in the background, hidden in AR
  keyboard-move.js      walking with WASD, thumbstick-move.js for controllers
src/utils/
  ai-ideas.js           the collection of suggestions
  menu-button.js        tiles and icons of the menu
  speech.js             voice input, headset.js for the headset's keyboard
  settings.js           saved choices from the introduction
public/                 logo and local font
tests/                  Playwright tests
ABGABE.txt              core flow, criteria and evidence for the submission
AI.txt                  AI declaration
```

Some components in `src/components/`, such as `hint-card.js`, come from the course example and are only used by the first version.
