const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

// Runs in the browser: "present" means facing the screen with eyes open
export async function loadDetector() {
  const url = `${CDN}/vision_bundle.mjs`
  const { FaceLandmarker, FilesetResolver } = await import(/* @vite-ignore */ url)
  const model = await FaceLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(`${CDN}/wasm`), {
    baseOptions: { modelAssetPath: MODEL }, runningMode: 'VIDEO', outputFaceBlendshapes: true,
  })
  return (video: HTMLVideoElement): boolean => {
    const result = model.detectForVideo(video, performance.now())
    const face = result.faceLandmarks?.[0]
    if (!face) return false
    const turn = (face[1].x - (face[234].x + face[454].x) / 2) / (face[454].x - face[234].x)
    const closed = (result.faceBlendshapes?.[0]?.categories || []).filter((c: any) => c.categoryName.startsWith('eyeBlink') && c.score > 0.6).length === 2
    return Math.abs(turn) < 0.18 && !closed
  }
}

let awaySince = 0
export function nudge(present: boolean) {
  if (present) { awaySince = 0; return }
  awaySince ||= Date.now()
  if (Date.now() - awaySince < 15000) return
  awaySince = Infinity // once per absence
  if (window.Notification?.permission === 'granted') new Notification('Focus Mirror', { body: 'Still studying? Come back when you are ready.' })
  const audio = new AudioContext(), tone = audio.createOscillator()
  tone.connect(audio.destination); tone.start(); tone.stop(audio.currentTime + 0.2)
  tone.onended = () => audio.close()
}
