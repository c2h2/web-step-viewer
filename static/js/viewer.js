import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.159/build/three.module.js";
import { OrbitControls } from "https://cdn.jsdelivr.net/npm/three@0.159/examples/jsm/controls/OrbitControls.js";

const OCCT_VERSION = "0.0.23";
const OCCT_CDN_BASE = `https://cdn.jsdelivr.net/npm/occt-import-js@${OCCT_VERSION}/dist`;

let occtScriptPromise = null;

async function ensureOcctLoaded() {
    if (typeof window === "undefined") {
        throw new Error("occt-import-js is not available outside the browser.");
    }

    if (window.occtimportjs) {
        return;
    }

    if (!occtScriptPromise) {
        occtScriptPromise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = `${OCCT_CDN_BASE}/occt-import-js.js`;
            script.async = true;
            script.crossOrigin = "anonymous";
            script.onload = () => resolve();
            script.onerror = () => {
                occtScriptPromise = null;
                reject(new Error("Failed to load occt-import-js."));
            };
            document.head.appendChild(script);
        });
    }

    await occtScriptPromise;

    if (!window.occtimportjs) {
        throw new Error("occt-import-js did not initialise correctly.");
    }
}

class OCCTImporter {
    constructor(moduleInstance) {
        this.module = moduleInstance;
    }

    static async Create() {
        await ensureOcctLoaded();
        const moduleInstance = await window.occtimportjs({
            locateFile: (file) => `${OCCT_CDN_BASE}/${file}`,
        });
        return new OCCTImporter(moduleInstance);
    }

    loadSTEP(buffer, options = {}) {
        return this.#read(buffer, options?.name ?? null);
    }

    importSTEP(buffer, name) {
        return this.#read(buffer, name ?? null);
    }

    readSTEP(buffer, options = {}) {
        const name = options?.fileName ?? options?.name ?? null;
        return this.#read(buffer, name);
    }

    #read(buffer, name) {
        if (!this.module?.ReadStepFile) {
            throw new Error("The OCCT module does not expose ReadStepFile.");
        }

        const typedArray = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        const result = this.module.ReadStepFile(typedArray, name);

        if (!result) {
            throw new Error("OCCT importer returned an empty result.");
        }

        return result;
    }
}

const canvas = document.getElementById("viewer");
const viewerWrapper = document.getElementById("viewer-wrapper");
const dropzone = document.getElementById("dropzone");
const fileInput = document.getElementById("file-input");
const loadingIndicator = document.getElementById("loading-indicator");
const modelNameEl = document.getElementById("model-name");
const modelFacesEl = document.getElementById("model-faces");
const modelEdgesEl = document.getElementById("model-edges");
const statusMessage = document.getElementById("status-message");
const axisButtons = document.querySelectorAll("[data-rotate-axis]");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111827);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
camera.position.set(220, 160, 180);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 0, 0);

scene.add(new THREE.AmbientLight(0xffffff, 0.5));

const sunLight = new THREE.DirectionalLight(0xffffff, 0.9);
sunLight.position.set(200, 300, 160);
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xfff1c1, 0.4);
fillLight.position.set(-160, -120, 80);
scene.add(fillLight);

const grid = new THREE.GridHelper(400, 40, 0x4b5563, 0x1f2937);
grid.position.y = -0.01;
scene.add(grid);

const modelGroup = new THREE.Group();
scene.add(modelGroup);

let importerPromise;

function resizeRenderer() {
    const { clientWidth, clientHeight } = viewerWrapper;
    if (clientWidth === 0 || clientHeight === 0) {
        return;
    }

    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
}

window.addEventListener("resize", resizeRenderer);
resizeRenderer();

function animate() {
    requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
}

animate();

dropzone.addEventListener("dragover", (event) => {
    event.preventDefault();
    dropzone.classList.add("dragover");
});

dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("dragover");
});

dropzone.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("dragover");
    const files = event.dataTransfer?.files;
    if (files?.length) {
        handleFile(files[0]);
    }
});

fileInput.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) {
        handleFile(file);
    }
});

axisButtons.forEach((button) => {
    const axis = button.dataset.rotateAxis;
    button.addEventListener("click", () => rotateModel(axis));
});

async function handleFile(file) {
    if (!file.name.toLowerCase().endsWith(".step") && !file.name.toLowerCase().endsWith(".stp")) {
        updateStatus(`Unsupported file: ${file.name}.`, "error");
        return;
    }

    try {
        toggleLoading(true);
        updateStatus(`Processing ${file.name}…`, "info");

        importerPromise ||= OCCTImporter.Create();
        const importer = await importerPromise;

        const buffer = await file.arrayBuffer();
        const result = await loadStep(importer, buffer, file.name);

        const { meshes, edges } = normalizeResult(result);

        updateScene(meshes, edges);
        focusCameraOnModel();

        const totalFaces = meshes.reduce((sum, mesh) => sum + mesh.faceCount, 0);
        const totalEdges = edges.reduce((sum, edge) => sum + edge.vertexCount, 0);

        modelNameEl.textContent = file.name;
        modelFacesEl.textContent = totalFaces.toLocaleString();
        modelEdgesEl.textContent = totalEdges.toLocaleString();

        updateStatus("STEP file rendered successfully.", "success");
    } catch (error) {
        console.error(error);
        updateStatus(`Unable to read STEP file. ${error.message || error}`, "error");
    } finally {
        toggleLoading(false);
    }
}

async function loadStep(importer, buffer, fileName) {
    if (typeof importer.loadSTEP === "function") {
        return importer.loadSTEP(buffer, { name: fileName });
    }

    if (typeof importer.importSTEP === "function") {
        return importer.importSTEP(buffer, fileName);
    }

    if (typeof importer.readSTEP === "function") {
        return importer.readSTEP(buffer, { fileName });
    }

    throw new Error("The OCCT importer does not expose a STEP loader.");
}

function normalizeResult(result) {
    // Some versions wrap meshes in result.meshes, others in result.children.
    const meshSource = Array.isArray(result?.meshes)
        ? result.meshes
        : Array.isArray(result?.children)
            ? result.children
            : [];

    const edgeSource = Array.isArray(result?.edges)
        ? result.edges
        : Array.isArray(result?.wires)
            ? result.wires
            : [];

    const meshes = meshSource.map((entry) => {
        const geometry = buildGeometry(entry);
        const material = buildMaterial(entry);

        let faceCount = 0;
        const index = geometry.getIndex();
        if (index) {
            faceCount = Math.round(index.count / 3);
        } else {
            const position = geometry.getAttribute("position");
            if (position) {
                faceCount = Math.round(position.count / 3);
            }
        }

        return { geometry, material, faceCount };
    });

    const edges = edgeSource
        .map((entry) => buildLine(entry))
        .filter(Boolean);

    return { meshes, edges };
}

function buildGeometry(entry) {
    const geometry = new THREE.BufferGeometry();

    const position = extractAttribute(entry, ["attributes", "position"], ["positions"]);
    if (position?.array || position instanceof Float32Array || Array.isArray(position)) {
        const array = position.array || position;
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(array, 3));
    }

    const normal = extractAttribute(entry, ["attributes", "normal"], ["normals"]);
    if (normal?.array || normal instanceof Float32Array || Array.isArray(normal)) {
        const array = normal.array || normal;
        geometry.setAttribute("normal", new THREE.Float32BufferAttribute(array, 3));
    }

    const color = extractAttribute(entry, ["attributes", "color"], ["colors"]);
    if (color?.array || color instanceof Float32Array || Array.isArray(color)) {
        const array = color.array || color;
        geometry.setAttribute("color", new THREE.Float32BufferAttribute(array, 3));
    }

    const index = entry.index?.array || entry.index || entry.indices;
    if (index) {
        const array = index.array || index;
        geometry.setIndex(Array.isArray(array) ? array : Array.from(array));
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return geometry;
}

function buildMaterial(entry) {
    const color = entry.color || entry.material?.color;

    const materialOptions = {
        color: new THREE.Color(0x0074f0),
        metalness: 0.1,
        roughness: 0.7,
        flatShading: false,
    };

    if (Array.isArray(color)) {
        const [r, g, b, a] = color;
        materialOptions.color = new THREE.Color(r ?? 0.2, g ?? 0.4, b ?? 0.7);
        if (typeof a === "number" && a < 1) {
            materialOptions.transparent = true;
            materialOptions.opacity = Math.max(0.1, a);
        }
    } else if (typeof color === "object" && color !== null) {
        const { r, g, b, a } = color;
        if ([r, g, b].every((value) => typeof value === "number")) {
            materialOptions.color = new THREE.Color(r, g, b);
        }
        if (typeof a === "number" && a < 1) {
            materialOptions.transparent = true;
            materialOptions.opacity = Math.max(0.1, a);
        }
    }

    if (geometryHasVertexColors(entry)) {
        materialOptions.vertexColors = true;
    }

    return new THREE.MeshStandardMaterial(materialOptions);
}

function geometryHasVertexColors(entry) {
    const colorAttr = extractAttribute(entry, ["attributes", "color"], ["colors"]);
    return Boolean(colorAttr?.array || colorAttr instanceof Float32Array || Array.isArray(colorAttr));
}

function buildLine(entry) {
    const points = extractAttribute(entry, ["attributes", "position"], ["positions"]);
    if (!points) {
        return null;
    }

    const array = points.array || points;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(array, 3));

    const material = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 1 });
    const line = new THREE.LineSegments(geometry, material);

    return {
        object: line,
        vertexCount: geometry.getAttribute("position").count,
    };
}

function extractAttribute(entry, primaryPath, fallbackKeys) {
    let current = entry;
    for (const key of primaryPath) {
        current = current?.[key];
        if (current === undefined || current === null) {
            break;
        }
    }
    if (current !== undefined && current !== null) {
        return current;
    }
    for (const key of fallbackKeys) {
        if (entry?.[key] !== undefined) {
            return entry[key];
        }
    }
    return null;
}

function rotateModel(axis) {
    if (!axis || modelGroup.children.length === 0) {
        return;
    }

    const step = Math.PI / 2;

    switch (axis.toLowerCase()) {
        case "x":
            modelGroup.rotation.x += step;
            break;
        case "y":
            modelGroup.rotation.y += step;
            break;
        case "z":
            modelGroup.rotation.z += step;
            break;
        default:
            return;
    }

    modelGroup.updateMatrixWorld(true);
}

function updateScene(meshes, edges) {
    while (modelGroup.children.length > 0) {
        const [child] = modelGroup.children;
        child.geometry?.dispose?.();
        child.material?.dispose?.();
        modelGroup.remove(child);
    }

    modelGroup.rotation.set(0, 0, 0);

    meshes.forEach(({ geometry, material }) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        modelGroup.add(mesh);
    });

    edges.forEach(({ object }) => {
        modelGroup.add(object);
    });
}

function focusCameraOnModel() {
    if (modelGroup.children.length === 0) {
        return;
    }

    const box = new THREE.Box3().setFromObject(modelGroup);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    if (!isFinite(size.length())) {
        return;
    }

    const maxDim = Math.max(size.x, size.y, size.z);
    const distance = maxDim * 2.5;

    const direction = new THREE.Vector3(1.2, 0.9, 1.3).normalize();
    const newPosition = center.clone().addScaledVector(direction, distance);

    camera.position.copy(newPosition);
    controls.target.copy(center);
    controls.update();
}

function toggleLoading(isLoading) {
    loadingIndicator.classList.toggle("hidden", !isLoading);
    dropzone.classList.toggle("dragover", isLoading);
}

function updateStatus(message, type) {
    statusMessage.textContent = message;

    statusMessage.dataset.state = type;
    statusMessage.classList.remove("error", "success", "info");
    if (type) {
        statusMessage.classList.add(type);
    }
}
