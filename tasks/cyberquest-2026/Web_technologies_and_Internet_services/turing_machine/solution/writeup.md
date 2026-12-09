```
## Машина Тьюринга  
> Автор: Dsprtthg
```

## Описание
Для доступа к различным уровням системы использовались специальные токены,
основанные на кодовых именах реальных военных операций. Возможно где-то есть информация о том, как они работают. 
## Решение
Подключаемся к сервису:
```text
http://[HOST]:[PORT]
```
<img width="1254" height="766" alt="image" src="https://github.com/user-attachments/assets/36e65b52-a890-40db-91ad-224ffc6d177c" />
1. Входим в учетную запись по предоставленным данным и попадаем на страницу, где предоставлен токен доступа и есть переход на панель администратора. Пробуем зайти на админ-панель и получаем ошибку о запрете доступа.
<img width="1071" height="718" alt="image" src="https://github.com/user-attachments/assets/fe8a4378-8fff-44a8-8588-21b5491e4400" />
2. Пробуем расшифровать токен с помощью декодера b64 и наблюдаем следующую информацию:
<img width="265" height="25" alt="image" src="https://github.com/user-attachments/assets/aa4ead04-ecf2-4333-8726-3c96a0c9da8d" />
3. Видим, что токен созадется по принципу username:OPERATION. Пробуем создать свой токен опираясь на тематику задания с username admin. Доступ по-прежнему запрещен.
<img width="367" height="182" alt="image" src="https://github.com/user-attachments/assets/3b418a06-56d1-4418-8837-da21fec17625" />
4. Пытаемся найти дополнительную информацию, перебираем директории с помощью dirb и находим каталог /internal_documentation на котором представлен участок кода отвечающий за генерацию токенов доступа.
<img width="918" height="847" alt="image" src="https://github.com/user-attachments/assets/e50bc38c-bb9c-4877-83d3-d0d94faea527" />
6. Генерируем токен доступа с правильными данными и получаем доступ к панели администратора.
<img width="882" height="913" alt="image" src="https://github.com/user-attachments/assets/af08c635-cd96-4fa5-8e02-8a4b220d0997" />

## Секретный код


```text
dWx0cmE=
```







