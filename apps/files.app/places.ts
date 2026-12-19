import { home, desktop } from 'std:disk'

export const homePlaces = [
  ['disk', 'Домашняя', 'House', home],
  ['desktop', 'Рабочий стол', 'Monitor', desktop],
  ['documents', 'Документы', 'FileText', home + '/Documents'],
  ['downloads', 'Загрузки', 'Download', home + '/Downloads'],
]
