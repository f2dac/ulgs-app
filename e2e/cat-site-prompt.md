Build a website in the current folder: a 3D cat walking in a loop on a small stylised scene, rendered in the browser.

Stack, with these exact versions (verified as the latest releases on npm on 2026-11-25). Pin them exactly, no ^ or ~:
- Runtime and package manager: Bun 1.4.5 (Docker image `oven/bun:1.4.5`)
- Frontend `web/`: next 16.4.6 (App Router, TypeScript), react 19.3.1, react-dom 19.3.1, tailwindcss 4.3.5 with @tailwindcss/postcss 4.3.5, shadcn 4.23.0 (create components/ui/button.tsx, card.tsx and slider.tsx in shadcn style, with a components.json), typescript 7.0.2, three 0.187.0, @types/three 0.187.0, @react-three/fiber 9.8.2, @react-three/drei 10.7.9
- Backend `api/`: elysia 2.0.0-rc.5 and @elysiajs/cors 1.4.3, run with Bun, listening on 0.0.0.0:4000

Features:
1. The cat is built from three.js primitives (body, head, ears, tail, four legs), no external model files. Legs swing, the tail sways, the body bobs as it walks around a circular path on a grassy ground with soft lighting and shadows. OrbitControls for the camera.
2. A shadcn Card overlay with a Slider for walking speed, a Button to pause or resume, and a Button "New cat" that fetches GET /api/cat from the Elysia backend and applies the returned name and fur colour.
3. Elysia: GET /health returns {"ok":true}; GET /api/cat returns {"name": random cat name, "color": random hex fur colour}.
4. Next.js calls the API through a rewrite `/api/:path*` -> `http://api:4000/api/:path*` (configurable with env API_URL, default http://localhost:4000).

Docker (must run on Docker Desktop for Windows as a local dev server):
- `docker-compose.yml` with services `web` (port 3000, `bun run dev` with next dev bound to 0.0.0.0) and `api` (port 4000, `bun --watch src/index.ts`), both on image oven/bun:1.4.5, source mounted as volumes, node_modules in named volumes, WATCHPACK_POLLING=true for hot reload on Windows.
- A Dockerfile per service is fine too. Include a `.dockerignore`.
- A short README.md with `docker compose up --build` and the URLs.

Steps: write all files, run `bun install` in web/ and api/ to create bun.lock files, run `bunx tsc --noEmit` in both, then run `docker compose up -d --build` and confirm http://localhost:3000 returns 200 and http://localhost:4000/health returns ok. Fix anything that fails. Do not commit to git. Finish with a one-paragraph summary.
