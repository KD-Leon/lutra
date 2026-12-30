import {
    Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial,
    SRGBColorSpace, Texture, WebGLRenderer,
} from "three";

export function drawCurrent(canvas: HTMLCanvasElement, image: HTMLImageElement) {
    const context = canvas.getContext("webgl2", { alpha: true });
    if (!context) return;
    const renderer = new WebGLRenderer({ canvas, context, alpha: true });
    const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 10);
    camera.position.z = 3;
    const scene = new Scene();
    const geometry = new PlaneGeometry(2, 2);
    const painting = new Texture(image);
    painting.colorSpace = SRGBColorSpace;
    painting.needsUpdate = true;
    const elapsed = { value: 0 };
    const material = new ShaderMaterial({
        uniforms: { elapsed, painting: { value: painting } },
        vertexShader: `
            varying vec2 surface;
            void main() {
                surface = vec2(uv.x, uv.y * .21);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
            }
        `,
        fragmentShader: `
            uniform sampler2D painting;
            uniform float elapsed;
            varying vec2 surface;
            void main() {
                float water = smoothstep(.1, .32, surface.x) * (1. - smoothstep(.78, .92, surface.x));
                water *= 1. - smoothstep(.17, .21, surface.y);
                float wave = sin(surface.y * 330. + elapsed * 1.6 + 2. * sin(surface.x * 28. + elapsed));
                vec2 ripple = vec2(.0018 * sin(elapsed + surface.y * 190.), .0013 * wave);
                gl_FragColor = texture2D(painting, surface + ripple * water);
                #include <colorspace_fragment>
            }
        `,
    });
    scene.add(new Mesh(geometry, material));
    const resize = new ResizeObserver(() => {
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    });
    resize.observe(canvas);
    function render(time: number) {
        elapsed.value = time / 1000;
        renderer.render(scene, camera);
    }
    const visibility = new IntersectionObserver(([entry]) => {
        renderer.setAnimationLoop(entry.isIntersecting ? render : null);
    });
    visibility.observe(canvas);
    return () => {
        visibility.disconnect();
        resize.disconnect();
        renderer.setAnimationLoop(null);
        geometry.dispose();
        material.dispose();
        painting.dispose();
        renderer.dispose();
        context.clear(context.COLOR_BUFFER_BIT);
    };
}
