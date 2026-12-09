```
## Двойной агент  
> Автор: Dsprtthg
```

## Описание
Офицер контрразведки внедряется в штаб противника под легендой рядового шифровальщика. Как быстро он сможет продвинуться по карьерной лестнице и получить необходимые данные?



## Решение

Подключаемся к сервису:

```text
http://[HOST]:[PORT]
```
<img width="1904" height="858" alt="image" src="https://github.com/user-attachments/assets/d09aa23e-eb64-4843-b846-78c3fc14ce2d" />

1. Входим в учетную запись с помощью предоставленных данных и переходим на страницу формирования донесений.

2. Пробуем сформировать первое донесение и также видим что на сайте есть функция предварительного просмотра.

3. Замечаем в заголовках <img width="265" height="40" alt="image" src="https://github.com/user-attachments/assets/b4058767-daf6-4ac5-adb8-def600a706ec" />
и предполагаем, что здесь задействован шаблонизатор jinja2. Пробуем экслуатацию SSTI.


```text
{{7+7}}
```
Сервер отклоняет запрос из-за использования запрещенных символов.

4. Замечаем:
<img width="580" height="33" alt="image" src="https://github.com/user-attachments/assets/d65dbe33-c68c-4c8b-bf67-11cdfb656bfc" />
Пробуем первую строку оставить как есть, а иньекцию поместить во вторую.
<img width="943" height="608" alt="image" src="https://github.com/user-attachments/assets/58b41adb-5c21-4f79-9a37-7fd9188daf35" />
Иньекция сработала! Сервер обрабатывает только первую строку ввода.

5. С помощью {{{session}} смотрим нашу роль.
<img width="771" height="30" alt="image" src="https://github.com/user-attachments/assets/0cc26928-c2c2-4f0d-8d92-1a3a2fc9de71" />

6. Иньекцией {{ session.update({'role': 'admin'}) }} изменяем свою роль на роль администратора и получаем доступ к секретному коду.

<img width="942" height="284" alt="image" src="https://github.com/user-attachments/assets/d32a0906-2971-400b-839b-621ea927783b" />

## Секретный код


```text
MTk4MjczNjQ1
```












