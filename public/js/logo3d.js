// Kbros 3D spinning logo (the owner's design: KBROS_3D_Spinning_Logo.html).
//
// The model, materials, lighting and spin are unchanged from that file. The
// only changes are for embedding it in the page:
//   - three.js r128 and the font are served from this site (/vendor/three-r128)
//     instead of public CDNs, so the security policy can block other origins;
//   - it renders inside the hero box ([data-logo3d]) instead of the whole
//     window, with the camera moved in or out (same angle) so the spinning
//     logo fills the box without being cut off;
//   - it pauses while off-screen or in a background tab (saves phone battery);
//   - with "reduce motion" turned on it shows a still front view;
//   - the static image in the hero stays until the first full frame is drawn,
//     so a device without WebGL still sees the logo.
(function () {
    'use strict';

    const container = document.querySelector('[data-logo3d]');
    if (!container || !window.THREE) return;

    // Found next to this script, so the site also works under a sub-path.
    const SCRIPT_URL = (document.currentScript && document.currentScript.src) || location.href;
    const FONT_URL = new URL('../vendor/three-r128/helvetiker_bold.typeface.json', SCRIPT_URL).href;
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const SPIN_SPEED = 0.45; // Radians per second
    const DEFAULT_CAM_POS = new THREE.Vector3(0, 0.28, 10.6);

    let scene, camera, renderer, pivotGroup;
    const clock = new THREE.Clock();
    let samplePoints = []; // used to fit the camera to the logo
    let aimY = 0.12;       // height the camera looks at (middle of the logo once measured)
    let running = false;
    let onScreen = true;
    let ready = false;     // typography loaded and first frame drawn

    /**
     * Generate high-resolution smooth CanvasTexture gradients
     */
    function createGradientTexture(stops, vertical = true) {
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        const grad = vertical
            ? ctx.createLinearGradient(0, 0, 0, 512)
            : ctx.createLinearGradient(0, 0, 512, 0);

        stops.forEach(([offset, color]) => grad.addColorStop(offset, color));
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        const tex = new THREE.CanvasTexture(canvas);
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = 8;
        return tex;
    }

    /**
     * Generate crisp high-resolution striped textures for fry carton & soda cup
     */
    function createStripedTexture(colorA, colorB, stripeCount = 12) {
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        const stripeWidth = canvas.width / stripeCount;

        for (let i = 0; i < stripeCount; i++) {
            ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
            ctx.fillRect(i * stripeWidth, 0, stripeWidth + 0.5, canvas.height);
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.encoding = THREE.sRGBEncoding;
        tex.anisotropy = 8;
        return tex;
    }

    /**
     * Build Refined, Vibrant 3D Fast-Food Models (Sub Sandwich, Fries, Soda Cup, Hot Dog)
     */
    function buildFoodItems() {
        const foodGroup = new THREE.Group();

        // Crisp deep-ink cartoon outline material (BackSide shell with normal offset for clean silhouette)
        const darkOutlineMat = new THREE.MeshBasicMaterial({
            color: 0x0d1017,
            side: THREE.BackSide
        });

        function addCleanOutline(mesh, thickness = 0.036) {
            const outlineGeo = mesh.geometry.clone();
            const pos = outlineGeo.attributes.position;
            const norm = outlineGeo.attributes.normal;
            if (pos && norm) {
                for (let i = 0; i < pos.count; i++) {
                    pos.setXYZ(
                        i,
                        pos.getX(i) + norm.getX(i) * thickness,
                        pos.getY(i) + norm.getY(i) * thickness,
                        pos.getZ(i) + norm.getZ(i) * thickness
                    );
                }
                pos.needsUpdate = true;
            }
            const outline = new THREE.Mesh(outlineGeo, darkOutlineMat);
            mesh.add(outline);
        }

        // ==========================================
        // 1. CENTER-TOP GOURMET SUB SANDWICH
        // ==========================================
        const subGroup = new THREE.Group();
        subGroup.position.set(-0.34, 1.32, 0.14);
        subGroup.rotation.set(0.07, 0.03, 0.05);

        const bunMat = new THREE.MeshStandardMaterial({
            color: 0xd97706,
            emissive: 0x92400e,
            emissiveIntensity: 0.08,
            roughness: 0.52,
            metalness: 0.02
        });
        const bunWarmMat = new THREE.MeshStandardMaterial({
            color: 0xea8c12,
            emissive: 0xb45309,
            emissiveIntensity: 0.08,
            roughness: 0.50,
            metalness: 0.02
        });

        // Smooth High-Segment Top Sub Bun
        const topBunGeo = new THREE.SphereGeometry(1.0, 48, 36, 0, Math.PI * 2, 0, Math.PI * 0.56);
        topBunGeo.scale(1.92, 0.58, 0.85);
        const topBun = new THREE.Mesh(topBunGeo, bunMat);
        topBun.position.set(0, 0.14, 0);
        addCleanOutline(topBun, 0.038);
        subGroup.add(topBun);

        // Clean Toasted Bread Score Marks
        const scoreMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.42 });
        for (let i = -2; i <= 2; i++) {
            const scoreGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.56, 16);
            const score = new THREE.Mesh(scoreGeo, scoreMat);
            score.position.set(i * 0.55, 0.56, 0.22);
            score.rotation.set(0.55, 0.2, -0.45);
            subGroup.add(score);
        }

        // Neat Glossy Sesame Seeds
        // Neat Sesame Seeds
        const seedGeo = new THREE.SphereGeometry(0.032, 16, 12);
        seedGeo.scale(1.65, 0.58, 0.92);
        const seedMat = new THREE.MeshStandardMaterial({
            color: 0xfef3c7,
            roughness: 0.45
        });
        const seedOffsets = [
            [-1.12, 0.50, 0.35], [-0.80, 0.58, 0.20], [-0.30, 0.63, 0.32],
            [0.20, 0.64, 0.25], [0.70, 0.59, 0.34], [1.15, 0.48, 0.28],
            [-0.55, 0.53, 0.48], [0.45, 0.55, 0.46], [0.95, 0.44, 0.44]
        ];
        seedOffsets.forEach(([sx, sy, sz], idx) => {
            const seed = new THREE.Mesh(seedGeo, seedMat);
            seed.position.set(sx, sy, sz);
            seed.rotation.set(0.32, idx * 0.45, -0.22);
            subGroup.add(seed);
        });

        // Smooth High-Segment Bottom Sub Bun
        const botBunGeo = new THREE.SphereGeometry(1.0, 48, 32, 0, Math.PI * 2, Math.PI * 0.46, Math.PI * 0.54);
        botBunGeo.scale(1.88, 0.42, 0.82);
        const botBun = new THREE.Mesh(botBunGeo, bunWarmMat);
        botBun.position.set(0, -0.18, 0);
        addCleanOutline(botBun, 0.038);
        subGroup.add(botBun);

        // Vivid Forest-Emerald Ruffled Lettuce Layer
        const lettuceGeo = new THREE.TorusGeometry(0.85, 0.145, 24, 96);
        lettuceGeo.scale(2.05, 0.55, 0.92);
        lettuceGeo.rotateX(Math.PI / 2);
        const lPos = lettuceGeo.attributes.position;
        for (let i = 0; i < lPos.count; i++) {
            const x = lPos.getX(i);
            const z = lPos.getZ(i);
            const wave = Math.sin(x * 7.5) * 0.062 + Math.cos(z * 9.0) * 0.038;
            lPos.setY(i, lPos.getY(i) + wave);
        }
        lettuceGeo.computeVertexNormals();
        const lettuceMat = new THREE.MeshStandardMaterial({
            color: 0x059669,
            emissive: 0x047857,
            emissiveIntensity: 0.12,
            roughness: 0.42
        });
        const lettuce = new THREE.Mesh(lettuceGeo, lettuceMat);
        lettuce.position.set(0, 0.14, 0.08);
        addCleanOutline(lettuce, 0.032);
        subGroup.add(lettuce);

        // Deep Ruby-Red Tomato Slices
        const tomatoMat = new THREE.MeshStandardMaterial({
            color: 0xdc2626,
            emissive: 0x991b1b,
            emissiveIntensity: 0.12,
            roughness: 0.32
        });
        for (let t = -1; t <= 1; t++) {
            const tomGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.095, 36);
            const tom = new THREE.Mesh(tomGeo, tomatoMat);
            tom.position.set(t * 0.92, 0.06, 0.36);
            tom.rotation.x = 0.18;
            subGroup.add(tom);
        }

        // Rich Smoky-Pink & Crimson Deli Meat Ribbons
        const hamMat = new THREE.MeshStandardMaterial({
            color: 0xf43f5e,
            emissive: 0xbe123c,
            emissiveIntensity: 0.10,
            roughness: 0.42
        });
        const salamiMat = new THREE.MeshStandardMaterial({
            color: 0xbe123c,
            emissive: 0x881337,
            emissiveIntensity: 0.12,
            roughness: 0.42
        });
        for (let m = -3; m <= 3; m++) {
            const meatGeo = new THREE.TorusGeometry(0.32, 0.078, 18, 36, Math.PI * 1.15);
            const meat = new THREE.Mesh(meatGeo, m % 2 === 0 ? hamMat : salamiMat);
            meat.position.set(m * 0.44, -0.02, 0.42);
            meat.rotation.set(0.25, 0.1, Math.PI * 0.95);
            subGroup.add(meat);
        }

        // Vibrant Cheddar-Orange Cheese Slices
        const cheeseMat = new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xd97706,
            emissiveIntensity: 0.12,
            roughness: 0.36
        });
        [-0.75, 0.15, 0.95].forEach((cx, idx) => {
            const cheeseGeo = new THREE.ConeGeometry(0.35, 0.34, 3);
            cheeseGeo.scale(1.2, 0.26, 1.1);
            const cheese = new THREE.Mesh(cheeseGeo, cheeseMat);
            cheese.position.set(cx, -0.10, 0.48);
            cheese.rotation.set(0.4, idx * 0.5, Math.PI);
            subGroup.add(cheese);
        });

        foodGroup.add(subGroup);

        // ==========================================
        // 2. TOP-LEFT CRISP FRENCH FRIES CARTON
        // ==========================================
        const friesGroup = new THREE.Group();
        friesGroup.position.set(-2.78, 1.05, 0.06);
        friesGroup.rotation.set(0.05, 0.08, 0.22);

        const cartonTex = createStripedTexture('#dc2626', '#fef3c7', 8);
        const cartonGeo = new THREE.CylinderGeometry(0.76, 0.54, 1.25, 4, 1);
        cartonGeo.rotateY(Math.PI / 4);
        cartonGeo.scale(1.08, 1.0, 0.68);
        const cartonMat = new THREE.MeshStandardMaterial({
            map: cartonTex,
            roughness: 0.38
        });
        const carton = new THREE.Mesh(cartonGeo, cartonMat);
        carton.position.y = -0.15;
        addCleanOutline(carton, 0.036);
        friesGroup.add(carton);

        // Inner warm shadow inside fry carton
        const innerBoxGeo = new THREE.BoxGeometry(1.02, 0.2, 0.58);
        const innerBoxMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.7 });
        const innerBox = new THREE.Mesh(innerBoxGeo, innerBoxMat);
        innerBox.position.y = 0.42;
        friesGroup.add(innerBox);

        // Rich Golden-Fried Potato Fries
        const fryMat = new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xd97706,
            emissiveIntensity: 0.12,
            roughness: 0.42
        });
        const fryGoldMat = new THREE.MeshStandardMaterial({
            color: 0xf59e0b,
            emissive: 0xb45309,
            emissiveIntensity: 0.12,
            roughness: 0.44
        });

        const fryConfigs = [
            { x: -0.45, y: 0.65, z: 0.08, h: 1.15, rz: 0.26, rx: 0.08 },
            { x: -0.30, y: 0.78, z: -0.06, h: 1.32, rz: 0.17, rx: -0.06 },
            { x: -0.15, y: 0.85, z: 0.10, h: 1.40, rz: 0.08, rx: 0.12 },
            { x: 0.00,  y: 0.88, z: -0.04, h: 1.45, rz: 0.00, rx: -0.08 },
            { x: 0.16,  y: 0.84, z: 0.09, h: 1.38, rz: -0.09, rx: 0.10 },
            { x: 0.32,  y: 0.76, z: -0.05, h: 1.28, rz: -0.18, rx: -0.05 },
            { x: 0.46,  y: 0.64, z: 0.06, h: 1.12, rz: -0.27, rx: 0.07 },
            { x: -0.25, y: 0.64, z: 0.18, h: 1.05, rz: 0.14, rx: 0.20 },
            { x: -0.04, y: 0.68, z: 0.20, h: 1.12, rz: 0.02, rx: 0.22 },
            { x: 0.20,  y: 0.65, z: 0.17, h: 1.06, rz: -0.13, rx: 0.19 }
        ];

        fryConfigs.forEach((f, idx) => {
            const fryGeo = new THREE.BoxGeometry(0.14, f.h, 0.13);
            const fry = new THREE.Mesh(fryGeo, idx % 3 === 0 ? fryGoldMat : fryMat);
            fry.position.set(f.x, f.y, f.z);
            fry.rotation.set(f.rx, 0.08 * idx, f.rz);
            addCleanOutline(fry, 0.024);
            friesGroup.add(fry);
        });

        foodGroup.add(friesGroup);

        // ==========================================
        // 3. TOP-RIGHT SODA CUP WITH COBALT BLUE STRAW
        // ==========================================
        const sodaGroup = new THREE.Group();
        sodaGroup.position.set(2.22, 0.88, 0.08);
        sodaGroup.rotation.set(0.05, -0.10, -0.12);

        const cupTex = createStripedTexture('#dc2626', '#fef3c7', 12);
        const cupGeo = new THREE.CylinderGeometry(0.66, 0.48, 1.48, 48);
        const cupMat = new THREE.MeshStandardMaterial({
            map: cupTex,
            roughness: 0.36
        });
        const cup = new THREE.Mesh(cupGeo, cupMat);
        addCleanOutline(cup, 0.036);
        sodaGroup.add(cup);

        // Crisp Cream-White Plastic Lid
        const lidMat = new THREE.MeshStandardMaterial({
            color: 0xf8fafc,
            roughness: 0.36
        });
        const lidRimGeo = new THREE.CylinderGeometry(0.71, 0.71, 0.11, 48);
        const lidRim = new THREE.Mesh(lidRimGeo, lidMat);
        lidRim.position.y = 0.76;
        addCleanOutline(lidRim, 0.032);
        sodaGroup.add(lidRim);

        const lidTopGeo = new THREE.CylinderGeometry(0.65, 0.69, 0.08, 48);
        const lidTop = new THREE.Mesh(lidTopGeo, lidMat);
        lidTop.position.y = 0.84;
        sodaGroup.add(lidTop);

        // Rich Cobalt-Blue Bent Straw
        const strawCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0.04, 0.78, 0.02),
            new THREE.Vector3(0.14, 1.38, 0.06),
            new THREE.Vector3(0.24, 1.56, 0.08),
            new THREE.Vector3(0.76, 1.72, 0.14)
        ]);
        const strawGeo = new THREE.TubeGeometry(strawCurve, 44, 0.068, 24, false);
        const strawMat = new THREE.MeshStandardMaterial({
            color: 0x0284c7,
            emissive: 0x0369a1,
            emissiveIntensity: 0.16,
            roughness: 0.32
        });
        const straw = new THREE.Mesh(strawGeo, strawMat);
        addCleanOutline(straw, 0.024);
        sodaGroup.add(straw);

        foodGroup.add(sodaGroup);

        // ==========================================
        // 4. RIGHT-SIDE HOT DOG WITH VIVID MUSTARD
        // ==========================================
        const hotdogGroup = new THREE.Group();
        hotdogGroup.position.set(2.38, -0.02, 0.14);
        hotdogGroup.rotation.set(0.12, -0.08, 0.14);

        const hdBunGeo = new THREE.CylinderGeometry(0.32, 0.32, 2.25, 32);
        hdBunGeo.rotateZ(Math.PI / 2);
        hdBunGeo.scale(1.0, 0.85, 0.95);

        const frontBunHalf = new THREE.Mesh(hdBunGeo, bunWarmMat);
        frontBunHalf.position.set(0, -0.08, 0.22);
        addCleanOutline(frontBunHalf, 0.032);
        hotdogGroup.add(frontBunHalf);

        const backBunHalf = new THREE.Mesh(hdBunGeo, bunMat);
        backBunHalf.position.set(0, 0.06, -0.18);
        addCleanOutline(backBunHalf, 0.032);
        hotdogGroup.add(backBunHalf);

        [-1.12, 1.12].forEach((endX) => {
            const capGeo = new THREE.SphereGeometry(0.30, 28, 24);
            capGeo.scale(0.9, 0.82, 0.9);
            const capFront = new THREE.Mesh(capGeo, bunWarmMat);
            capFront.position.set(endX, -0.08, 0.22);
            hotdogGroup.add(capFront);

            const capBack = new THREE.Mesh(capGeo, bunMat);
            capBack.position.set(endX, 0.06, -0.18);
            hotdogGroup.add(capBack);
        });

        // Rich Savory Sausage
        const sausageGeo = new THREE.CylinderGeometry(0.24, 0.24, 2.58, 36);
        sausageGeo.rotateZ(Math.PI / 2);
        const sausageMat = new THREE.MeshStandardMaterial({
            color: 0xc21833,
            emissive: 0x881337,
            emissiveIntensity: 0.14,
            roughness: 0.34
        });
        const sausage = new THREE.Mesh(sausageGeo, sausageMat);
        sausage.position.set(0.05, 0.12, 0.03);
        addCleanOutline(sausage, 0.030);
        hotdogGroup.add(sausage);

        [-1.24, 1.34].forEach((sx) => {
            const tipGeo = new THREE.SphereGeometry(0.24, 28, 24);
            const tip = new THREE.Mesh(tipGeo, sausageMat);
            tip.position.set(sx, 0.12, 0.03);
            hotdogGroup.add(tip);
        });

        // Saturated Mustard-Gold Squiggle
        const mustardPoints = [];
        for (let i = 0; i <= 48; i++) {
            const t = (i / 48) * 2 - 1;
            const mx = t * 1.15 + 0.05;
            const mz = Math.sin(t * Math.PI * 4.5) * 0.12 + 0.05;
            const my = 0.34;
            mustardPoints.push(new THREE.Vector3(mx, my, mz));
        }
        const mustardCurve = new THREE.CatmullRomCurve3(mustardPoints);
        const mustardGeo = new THREE.TubeGeometry(mustardCurve, 64, 0.038, 16, false);
        const mustardMat = new THREE.MeshStandardMaterial({
            color: 0xeab308,
            emissive: 0xca8a04,
            emissiveIntensity: 0.16,
            roughness: 0.32
        });
        const mustard = new THREE.Mesh(mustardGeo, mustardMat);
        hotdogGroup.add(mustard);

        foodGroup.add(hotdogGroup);

        return foodGroup;
    }

    /**
     * Build 3D Extruded "KBROS" Typography with Rich Saturated Gradients & Clean Ink Outlines
     */
    function buildTypography(font) {
        const textGroup = new THREE.Group();

        const inkMat = new THREE.MeshStandardMaterial({
            color: 0x0d1017,
            roughness: 0.45,
            metalness: 0.05
        });

        // 1. Giant Stylized "K" with Saturated Amber-Gold -> Deep Crimson-Orange Gradient
        const kGradientTex = createGradientTexture([
            [0.0, '#facc15'],  // Rich golden-yellow top
            [0.34, '#f59e0b'], // Deep amber-gold
            [0.68, '#ea580c'], // Rich burnt-orange
            [1.0, '#dc2626']   // Deep crimson-red bottom
        ], true);

        const kGeo = new THREE.TextGeometry('K', {
            font: font,
            size: 2.38,
            height: 0.56,
            curveSegments: 24,
            bevelEnabled: true,
            bevelThickness: 0.09,
            bevelSize: 0.07,
            bevelOffset: 0,
            bevelSegments: 8
        });
        kGeo.computeBoundingBox();
        const kBBox = kGeo.boundingBox;
        const kHeight = kBBox.max.y - kBBox.min.y;
        const kPos = kGeo.attributes.position;
        const kUv = kGeo.attributes.uv;
        for (let i = 0; i < kPos.count; i++) {
            const y = kPos.getY(i);
            const v = (y - kBBox.min.y) / kHeight;
            kUv.setXY(i, 0.5, Math.max(0, Math.min(1, v)));
        }
        kUv.needsUpdate = true;

        const kMat = new THREE.MeshStandardMaterial({
            map: kGradientTex,
            emissive: 0xd97706,
            emissiveIntensity: 0.10,
            roughness: 0.32,
            metalness: 0.04
        });
        const kMesh = new THREE.Mesh(kGeo, kMat);
        kMesh.position.set(-3.88, -1.32, 0.02);
        kMesh.rotation.set(0, 0.02, 0.04);

        const kShadowGeo = new THREE.TextGeometry('K', {
            font: font,
            size: 2.38,
            height: 0.50,
            curveSegments: 24,
            bevelEnabled: true,
            bevelThickness: 0.08,
            bevelSize: 0.17,
            bevelSegments: 6
        });
        const kShadow = new THREE.Mesh(kShadowGeo, inkMat);
        kShadow.position.set(0, 0, -0.02);
        kMesh.add(kShadow);

        textGroup.add(kMesh);

        // 2. Bold Rich Golden-Yellow "BROS" Letters
        const brosGradientTex = createGradientTexture([
            [0.0, '#fde047'],
            [0.30, '#facc15'],
            [0.72, '#f59e0b'],
            [1.0, '#d97706']
        ], true);

        const brosLetters = [
            { char: 'B', x: -1.62, y: -1.04, z: 0.02, rotZ: 0.03, scale: 1.04 },
            { char: 'R', x: -0.22, y: -1.02, z: 0.02, rotZ: 0.01, scale: 1.00 },
            { char: 'O', x: 1.15,  y: -1.03, z: 0.02, rotZ: -0.02, scale: 1.00 },
            { char: 'S', x: 2.55,  y: -1.02, z: 0.02, rotZ: -0.04, scale: 1.02 }
        ];

        brosLetters.forEach((item) => {
            const lGeo = new THREE.TextGeometry(item.char, {
                font: font,
                size: 1.62 * item.scale,
                height: 0.50,
                curveSegments: 24,
                bevelEnabled: true,
                bevelThickness: 0.08,
                bevelSize: 0.06,
                bevelSegments: 8
            });
            lGeo.computeBoundingBox();
            const lBBox = lGeo.boundingBox;
            const lHeight = lBBox.max.y - lBBox.min.y;
            const lPos = lGeo.attributes.position;
            const lUv = lGeo.attributes.uv;
            for (let i = 0; i < lPos.count; i++) {
                const y = lPos.getY(i);
                const v = (y - lBBox.min.y) / lHeight;
                lUv.setXY(i, 0.5, Math.max(0, Math.min(1, v)));
            }
            lUv.needsUpdate = true;

            const lMat = new THREE.MeshStandardMaterial({
                map: brosGradientTex,
                emissive: 0xd97706,
                emissiveIntensity: 0.10,
                roughness: 0.32,
                metalness: 0.04
            });
            const lMesh = new THREE.Mesh(lGeo, lMat);
            lMesh.position.set(item.x, item.y, item.z);
            lMesh.rotation.z = item.rotZ;

            const lOutlineGeo = new THREE.TextGeometry(item.char, {
                font: font,
                size: 1.62 * item.scale,
                height: 0.44,
                curveSegments: 24,
                bevelEnabled: true,
                bevelThickness: 0.07,
                bevelSize: 0.15,
                bevelSegments: 6
            });
            const lOutline = new THREE.Mesh(lOutlineGeo, inkMat);
            lOutline.position.set(0, 0, -0.02);
            lMesh.add(lOutline);

            textGroup.add(lMesh);
        });

        return textGroup;
    }

    /**
     * Initialize Transparent Scene, Studio Reflections, 3-Point Lighting, and 3D Logo
     */
    function init() {
        // 1. Transparent Scene
        scene = new THREE.Scene();
        scene.background = null;

        // 2. Camera
        camera = new THREE.PerspectiveCamera(38, size().w / size().h, 0.1, 100);
        camera.position.copy(DEFAULT_CAM_POS);
        camera.lookAt(0, 0.12, 0);

        // 3. Renderer with true Alpha Transparency
        renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance'
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.88;
        renderer.domElement.className = 'logo3d-canvas';
        renderer.domElement.setAttribute('role', 'img');
        renderer.domElement.setAttribute('aria-label', container.getAttribute('data-label') || 'Kbros');

        // 4. Subtle Studio Environment Map (low intensity so colors aren't washed out by white reflections)
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        scene.environment = pmremGenerator.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.35;

        // 5. Balanced 3-Point Studio Lighting (calibrated for deep, rich color saturation)
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.42);
        scene.add(ambientLight);

        const keyLight = new THREE.DirectionalLight(0xfffbeb, 0.85);
        keyLight.position.set(5, 8, 9);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.45);
        fillLight.position.set(-7, 3, 6);
        scene.add(fillLight);

        const rimLightWarm = new THREE.DirectionalLight(0xf59e0b, 0.55);
        rimLightWarm.position.set(4, 4, -8);
        scene.add(rimLightWarm);

        const rimLightCool = new THREE.DirectionalLight(0x0284c7, 0.50);
        rimLightCool.position.set(-5, -2, -7);
        scene.add(rimLightCool);

        // 6. Double-Sided Back-to-Back 3D Logo Assembly
        pivotGroup = new THREE.Group();
        scene.add(pivotGroup);

        const frontFaceGroup = new THREE.Group();
        const backFaceGroup = new THREE.Group();
        backFaceGroup.rotation.y = Math.PI;

        frontFaceGroup.add(buildFoodItems());
        backFaceGroup.add(buildFoodItems());

        pivotGroup.add(frontFaceGroup);
        pivotGroup.add(backFaceGroup);

        // 7. Load Bold 3D Font for Chunky Beveled Typography on Both Sides
        const fontLoader = new THREE.FontLoader();
        fontLoader.load(
            FONT_URL,
            function (loadedFont) {
                frontFaceGroup.add(buildTypography(loadedFont));
                backFaceGroup.add(buildTypography(loadedFont));
                measure();
                resize();
                renderer.render(scene, camera);
                if (!ready) {
                    ready = true;
                    container.appendChild(renderer.domElement);
                    container.classList.add('is-3d');
                }
                if (reducedMotion) return;
                watchVisibility();
                play();
            },
            undefined,
            function () {
                // Font missing: keep the static logo image.
                renderer.dispose();
            }
        );

        if (window.ResizeObserver) new ResizeObserver(onWindowResize).observe(container);
        else window.addEventListener('resize', onWindowResize, false);
    }

    function size() {
        return { w: Math.max(1, container.clientWidth), h: Math.max(1, container.clientHeight) };
    }

    // Points that outline the logo: the corners of every part's bounding box,
    // taken with the logo facing the camera.
    function measure() {
        const spin = pivotGroup.rotation.y;
        const lift = pivotGroup.position.y;
        pivotGroup.rotation.y = 0;
        pivotGroup.position.y = 0;
        pivotGroup.updateMatrixWorld(true);
        const box = new THREE.Box3();
        samplePoints = [];
        pivotGroup.children[0].traverse(function (obj) {
            if (!obj.isMesh) return;
            box.setFromObject(obj);
            for (let i = 0; i < 8; i++) {
                samplePoints.push(new THREE.Vector3(
                    i & 1 ? box.max.x : box.min.x,
                    i & 2 ? box.max.y : box.min.y,
                    i & 4 ? box.max.z : box.min.z
                ));
            }
        });
        pivotGroup.rotation.y = spin;
        pivotGroup.position.y = lift;
        pivotGroup.updateMatrixWorld(true);
        if (samplePoints.length) {
            let minY = Infinity, maxY = -Infinity;
            for (const p of samplePoints) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
            aimY = (minY + maxY) / 2;
        }
    }

    // Same viewing angle as the original camera, moved closer or farther.
    function placeCamera(scale) {
        camera.position.set(
            DEFAULT_CAM_POS.x * scale,
            aimY + (DEFAULT_CAM_POS.y - 0.12) * scale,
            DEFAULT_CAM_POS.z * scale
        );
        camera.lookAt(0, aimY, 0);
    }

    // Does the whole logo stay inside the view at every angle of the spin?
    function fits(scale) {
        placeCamera(scale);
        camera.updateMatrixWorld(true);
        camera.updateProjectionMatrix();
        const angles = reducedMotion ? 1 : 16;
        const rot = new THREE.Matrix4();
        const v = new THREE.Vector3();
        for (let a = 0; a < angles; a++) {
            rot.makeRotationY((a / angles) * Math.PI * 2);
            for (let i = 0; i < samplePoints.length; i++) {
                v.copy(samplePoints[i]).applyMatrix4(rot);
                v.y += v.y > 0 ? 0.06 : -0.06; // the gentle float
                v.project(camera);
                if (Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.94) return false;
            }
        }
        return true;
    }

    // Move the camera in or out until the spinning logo just fills the box.
    function resize() {
        const { w, h } = size();
        camera.aspect = w / h;
        let scale = 1;
        if (samplePoints.length) {
            let lo = 0.35, hi = 4;
            for (let i = 0; i < 16; i++) {
                const mid = (lo + hi) / 2;
                if (fits(mid)) hi = mid; else lo = mid;
            }
            scale = hi;
        }
        placeCamera(scale);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
    }

    function onWindowResize() {
        if (!renderer) return;
        resize();
        if (!running && ready) renderer.render(scene, camera);
    }

    /**
     * Smooth Continuous 360-Degree Turntable Loop
     */
    function animate() {
        if (!running) return;
        requestAnimationFrame(animate);

        // Cap the step so the logo does not jump after the tab was hidden.
        const delta = Math.min(clock.getDelta(), 0.1);
        const elapsed = clock.getElapsedTime();

        // Slow, steady 360-degree Y-axis rotation
        pivotGroup.rotation.y += SPIN_SPEED * delta;

        // Subtle gentle vertical float
        pivotGroup.position.y = Math.sin(elapsed * 1.8) * 0.06;

        renderer.render(scene, camera);
    }

    function play() {
        if (running || !onScreen || document.hidden || reducedMotion) return;
        running = true;
        clock.getDelta();
        requestAnimationFrame(animate);
    }

    function pause() {
        running = false;
    }

    function watchVisibility() {
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) pause(); else play();
        });
        if (window.IntersectionObserver) {
            new IntersectionObserver(function (entries) {
                onScreen = entries[0].isIntersecting;
                if (onScreen) play(); else pause();
            }).observe(container);
        }
    }

    try {
        init();
        renderer.domElement.addEventListener('webglcontextlost', function (e) {
            e.preventDefault();
            pause();
            container.classList.remove('is-3d');
        });
    } catch (err) {
        // No WebGL (or it failed): the static logo image stays in place.
        if (window.console) console.warn('3D logo unavailable', err);
    }
})();
