import { parseExercise, type Exercise } from './exercise.ts'

// Тестовые упражнения для обкатки движка. Боевые цели назначат врачи (Этап 4).
// У цели есть запас: камера ошибается в среднем на 8.6° [MP]. Норма подвижности не равна цели.
// «ориентир»: источник задаёт суть, число подобрано нами. «наше»: источника с числом нет.
// [MP] https://pmc.ncbi.nlm.nih.gov/articles/PMC9824231/
export const EXERCISES: Exercise[] = [
  {
    id: 'squat',
    name: 'name-squat',
    targetLandmarks: ['hip', 'knee', 'ankle'],
    // rest: наше, колено почти прямое. target: сгибание 80°, это «полуприсед» 70–100°:
    // https://pubmed.ncbi.nlm.nih.gov/20182386/
    angleThresholds: { rest: 160, target: 100 },
    cameraOrientation: 'side',
    rom: 'flexion',
    minRepMs: 800, // наше
    maxRepMs: 30_000, // наше
    cues: { short: 'squat-low', rest: 'squat-rest' },
    formRules: [
      // ориентир «не наклоняйтесь вперёд», 45° наше (верный присед на тесте 32°):
      // https://www.orthoinfo.org/globalassets/pdfs/2017-rehab_knee.pdf
      { id: 'lean', kind: 'lean', max: 45, effect: 'hint', cue: 'squat-lean' },
      // наше: в приседе сгибаются обе ноги, иначе это подъём ноги
      {
        id: 'one-leg', kind: 'angle', joints: ['hip', 'knee', 'ankle'], otherSide: true,
        max: 140, judge: 'rep', effect: 'reject', cue: 'squat-both-legs',
      },
    ],
  },
  {
    id: 'arm-raise',
    name: 'name-arm-raise',
    targetLandmarks: ['hip', 'shoulder', 'elbow'],
    // rest: наше, опущенная рука даёт 13–24°. target: уровень плеча это 90°, берём 80° с запасом:
    // https://www.orthoinfo.org/recovery/rotator-cuff-and-shoulder-conditioning-program
    angleThresholds: { rest: 30, target: 80 },
    cameraOrientation: 'front',
    rom: 'angle',
    minRepMs: 800, // наше
    maxRepMs: 30_000, // наше
    cues: { short: 'arm-high', rest: 'arm-rest' },
    formRules: [
      // ориентир «рука прямая», 150° наше:
      // https://www.orthoinfo.org/recovery/rotator-cuff-and-shoulder-conditioning-program
      {
        id: 'elbow', kind: 'angle', joints: ['shoulder', 'elbow', 'wrist'],
        min: 150, judge: 'moment', effect: 'hint', cue: 'arm-elbow',
      },
      { id: 'lean', kind: 'lean', max: 12, effect: 'hint', cue: 'arm-lean' }, // наше
    ],
  },
  {
    id: 'knee-flexion',
    name: 'name-knee-flexion',
    targetLandmarks: ['hip', 'knee', 'ankle'],
    // ориентир «пятку к ягодице, насколько не больно», числа наши (норма 133–153°):
    // https://www.orthoinfo.org/globalassets/pdfs/2017-rehab_knee.pdf
    angleThresholds: { rest: 160, target: 100 },
    cameraOrientation: 'side',
    rom: 'flexion',
    minRepMs: 500, // наше
    maxRepMs: 30_000, // наше
    cues: { short: 'knee-more', rest: 'knee-rest' },
    formRules: [
      // ориентир «бёдра параллельны», 150° наше: https://cuh.nhs.uk/patient-information/knee-exercises
      {
        id: 'thigh', kind: 'angle', joints: ['shoulder', 'hip', 'knee'],
        min: 150, judge: 'moment', effect: 'hint', cue: 'knee-thigh',
      },
      // наше: стоя на записи наклон до 11°. После thigh: если нарушены оба, на экране эта подсказка
      { id: 'lean', kind: 'lean', max: 20, effect: 'hint', cue: 'knee-back' },
      // наше: сильный вынос бедра это присед или подъём колена. 10° до подсказки: запас на ошибку камеры
      {
        id: 'thigh-far', kind: 'angle', joints: ['shoulder', 'hip', 'knee'],
        min: 140, judge: 'rep', effect: 'reject', cue: 'knee-hip', // верно и для спины, и для бедра
      },
      // ориентир «вес на одной ноге», 140° наше: опорная нога согнута, значит это присед
      // https://ca.physitrack.com/home-exercise-video/otago-standing-hamstring-curl
      {
        id: 'standing-leg', kind: 'angle', joints: ['hip', 'knee', 'ankle'], otherSide: true,
        min: 140, judge: 'rep', effect: 'reject', cue: 'knee-standing-leg',
      },
    ],
  },
]

export function findExercise(id: string): Exercise {
  const found = EXERCISES.find((e) => e.id === id)
  if (!found) throw new Error(`Нет упражнения «${id}». Есть: ${EXERCISES.map((e) => e.id).join(', ')}`)
  return parseExercise(found)
}
