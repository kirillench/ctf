```
## Чёрный рынок  
> Автор: em3rc0mhk
```
К вам в руки попал зашифрованный файл.... хм,  что же делать? Роясь на просторах DarkNet вам удалось найти странный товар, который судя по описанию содержит нужный скрипт для расшифровки, но... у вас не хватает денег, чтобы его купить... Что же делать?
Пользователю даётся файл ```bash Nocturnal.bin```


## Решение

Подключаемся к сервису:

```text
http://[HOST]:[PORT]
```
<img width="1904" height="946" alt="image" src="https://github.com/user-attachments/assets/f72f948d-6cb3-4cdf-8aa1-9ca788b2b5da" />
1. Проходим регистрацию и логинмся. Нас встречает главная страница маркета с множеством товаров. Видим, что каждому пользователю выдаётся баланс 0.05 BTC <img width="326" height="111" alt="image" src="https://github.com/user-attachments/assets/2c904743-75dd-4d7e-acf2-621cd7dd3e9d" />

2. В поиске вбиваем "Nocturnal" - название данного файла. Видим необходимый товар и добавляем в корзину<img width="315" height="502" alt="image" src="https://github.com/user-attachments/assets/cdddd659-9878-4c9d-8bde-60943ce6cf17" />

3. Переходим в корзину и пробуем купить, но видим  <img width="524" height="185" alt="image" src="https://github.com/user-attachments/assets/6add5ea3-0439-4a82-afd5-6fd9abceee3e" />.
4. Перехватываем запрос на покупку с помощью Burp Suite <img width="779" height="625" alt="image" src="https://github.com/user-attachments/assets/3a5f316a-1d62-4607-a5d5-22db3d6ab9ff" />, пробуем изменить количество товара на отрицательное и получим: <img width="475" height="235" alt="image" src="https://github.com/user-attachments/assets/0da423db-8213-4e18-83b1-067385d2f4aa" />
Автор забыл добавить ограничение на отрицательное количество товара, примерно так это реализовано: баланс_после=баланс_до - (количество_товара * стоимость), сделав количество товара отрицательным мы УВЕЛИЧИЛИ свой баланс. Вот она, логика!
5. Покупаем товар, найденый в шаге 2, нам выдаётся такой скрипт <img width="855" height="222" alt="image" src="https://github.com/user-attachments/assets/6b5ad87a-5e9f-4100-af37-cd65eafa8acc" />
Выполняем код, ГОТОВО!
<img width="535" height="359" alt="image" src="https://github.com/user-attachments/assets/da4b9665-aeae-4001-a656-8255e5c1eabe" />


## Флаг

```text
FLAG{Bu1sn3ss_l0gic_for_th3_w1n!}
```











