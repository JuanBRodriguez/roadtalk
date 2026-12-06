# RoadTalk — Coach de Inglés Manos Libres con Gemini

Aplicación Web Progresiva (PWA) diseñada para aprender y practicar inglés hablando con **Gemini** de forma segura mientras manejas.

## Características principales

- **Gemini Live API (Audio nativo en tiempo real)**: conversación bidireccional de baja latencia por WebSocket (PCM 16kHz / 24kHz) con voces naturales (`Aoede`, `Puck`, `Kore`, `Charon`, `Fenrir`, `Zephyr`) e interrupción natural.
- **Modo Estándar de respaldo**: reconocimiento de voz + Gemini REST (`generateContent`) + síntesis de voz del navegador, con cambio automático si falla la señal en carretera.
- **Modo Demo sin API Key**: permite probar la cabina de manejo y los reportes antes de configurar tu clave.
- **4 modos de práctica**:
  1. Conversación libre con correcciones amables.
  2. Roleplay de situaciones reales (entrevista laboral, aeropuerto, reuniones, restaurante, hotel, charla informal o escenario propio).
  3. Vocabulario y shadowing (escucha, repite y afina pronunciación).
  4. Sesión guiada mixta (calentamiento de 3 frases + charla).
- **Nivel configurable (A1 a C2)**, ayuda opcional en español, estilo de corrección y velocidad de habla.
- **Diseño seguro para manejar**: cabina de alto contraste (modo noche automotriz y modo día), botones grandes sin distracciones, bloqueo de pantalla activa (*Wake Lock API*), controles por volante/Bluetooth (*Media Session API*) y modo altavoz anti-eco.
- **Resumen post-manejo**: al finalizar el viaje, Gemini genera un informe con puntaje de fluidez, correcciones ("Dijiste → Mejor forma"), vocabulario nuevo con pronunciación y banco personal guardado en el dispositivo.

## Cómo ejecutar localmente

```bash
npm install
npm run dev
```

Para generar el build de producción listo para desplegar:

```bash
npm run build
```

## Cómo usarla en tu celular mientras manejas

Los navegadores móviles (Chrome en Android / Safari en iOS) exigen **HTTPS** para usar el micrófono e instalar la PWA:

1. Despliega la carpeta `dist/` (tras `npm run build`) en **Vercel**, **Netlify**, **Cloudflare Pages** o **GitHub Pages** (todos incluyen HTTPS gratis).
2. Abre la URL HTTPS en tu teléfono:
   - **Android (Chrome)**: Menú `⋮` → **Instalar aplicación** o **Añadir a pantalla de inicio**.
   - **iPhone (Safari)**: Botón **Compartir** → **Añadir a pantalla de inicio**.
3. Abre **RoadTalk**, toca **Conectar Gemini**, pega tu API Key gratuita de [Google AI Studio](https://aistudio.google.com/apikey) y pulsa **Probar**.
4. Conecta tu celular al Bluetooth del auto, configura tu viaje antes de arrancar y pulsa **Iniciar viaje manos libres**.
