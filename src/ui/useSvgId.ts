import { useId } from 'react'

// Имя для url(#…): двоеточие там не годится
export const useSvgId = () => useId().replace(/\W/g, '')
