# STEP Viewer

Browser-based viewer for STEP (`.step` / `.stp`) CAD files. The app provides a simple Flask backend to serve the UI while all geometry processing happens client-side using `occt-import-js` and `three.js`.

## Features
- Drag-and-drop or file picker upload for STEP files.
- Local triangulation via WebAssembly; files never leave the browser.
- Interactive orbit, pan, and zoom controls powered by `OrbitControls`.
- Quick axis rotation shortcuts plus live face/edge counts.

## Prerequisites
- Python 3.10+ (recommended)
- Node/JavaScript tooling is not required; static assets are bundled already.

## Installation
```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install --upgrade pip
pip install -r requirements.txt
```

## Running the App
```bash
flask --app app run --debug
```

Visit `http://localhost:5000` and upload a `.step` / `.stp` file. Use the mouse or trackpad to explore the generated mesh; right-click to pan and the scroll wheel to zoom.

## Project Layout
- `app.py` – Flask application factory and route setup.
- `templates/index.html` – Main page shell and import map.
- `static/js/viewer.js` – STEP parsing, Three.js scene setup, and UI behaviour.
- `static/css/styles.css` – Layout and presentation styles.

## Notes
- `occt-import-js` is loaded from a CDN; an internet connection is required for the viewer to work.
- Large STEP files can take several seconds to process inside the browser depending on hardware.

