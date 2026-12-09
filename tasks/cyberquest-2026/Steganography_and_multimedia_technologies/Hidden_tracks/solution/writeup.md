# Скрытые следы
`Автор: Murcellline`

Наш агент в глубоком прикрытии прислал последнее фото перед потерей связи. Он всегда славился любовью к архаичным методам шифрования и дикой природе. Всё, что у нас есть — это изображение и уверенность, что он оставил ключ к данным на виду. Вернее, внутри.

## Решение:

Используя утилиту ***strings*** в командной строке можем заметить, что внутри фотографии лежит файл ***flag.txt***.

<img width="479" height="132" alt="image" src="https://github.com/user-attachments/assets/cbac3882-5ae5-476e-8423-85a53c35136a" />

Чтобы его достать используем утилиту ***Binwalk***:

<img width="1396" height="274" alt="image" src="https://github.com/user-attachments/assets/529cb17c-5a82-4fa5-b526-7627b52f2abc" />

Мы достаем архив, однако нигде нет намеков на пароль. Для взлома запороленного архива воспользуемся утилитой ***Fcrackzip*** и словарем с паролями ***rockyou.txt***.

<img width="895" height="134" alt="image" src="https://github.com/user-attachments/assets/93c6b268-b135-438c-9577-4609ac43a5cd" />

Отлично!!! Пароль найден, теперь можем открыть архив и прочитать файл с флагом внутри него.

<img width="952" height="245" alt="image" src="https://github.com/user-attachments/assets/6608b5bf-c517-420a-8485-30e8d7efe0ac" />

## Флаг:

`VKA{z1p-arch1v3s_4r3nt_7h4t_h4rd_t0_cr4ck}`
