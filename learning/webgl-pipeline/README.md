# Как работает WebGL

Пройди путь от треугольника до системы из миллиона частиц. У каждого этапа есть свой фрагмент кода.

Откройте index.html и нажмите F5. 

## Эксперимент

В вершинном шейдере замените gl_PointSize = S на gl_PointSize = S * 2.0. Сравните точки и треугольники.

Найдите места вызова gl.drawArrays. Какой режим использует размер точки? Проверьте, поменялась ли геометрия при том же значении gl_Position.

Запишите наблюдения в Notes.

Видео HellCord — https://www.youtube.com/shorts/fCcHSHJyQXE
Исходники — https://github.com/hellcord/demos/blob/main/webgl-pipeline/index.html
