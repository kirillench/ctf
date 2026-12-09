def solve_equation(a, b, c):
    if a == 0:
        if b == 0:
            return None
        return "linear", -c/b 
    
    D = b**2 - 4 * a * c
    
    if D < 0:
        return "no_roots"
    elif D == 0:
        x = -b / (2 * a)
        return "one_root", x
    else:
        sqrt_D = D**0.5
        x1 = (-b - sqrt_D) / (2 * a)
        x2 = (-b + sqrt_D) / (2 * a)
        return "two_roots", x1, x2

def count_task():
    count_D_neg = 0
    count_one_root = 0
    count_max_x_zero = 0
    
    with open("task.txt", mode="r") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
                
            parts = line.split()
            if len(parts) != 3:
                continue
                
            try:
                a, b, c = map(float, parts)
            except ValueError:
                continue
            
            result = solve_equation(a, b, c)
            
            if result == "no_roots":
                count_D_neg += 1
            elif result is None:
                continue
            elif result[0] == "one_root":
                count_one_root += 1
                if abs(result[1]) < 1e-12:  
                    count_max_x_zero += 1
            elif result[0] == "linear":
                count_one_root += 1
                if abs(result[1]) < 1e-12:
                    count_max_x_zero += 1
            elif result[0] == "two_roots":
                x1, x2 = result[1], result[2]
                max_root = max(x1, x2)
                if abs(max_root) < 1e-12:  
                    count_max_x_zero += 1
    
    print(f"Количество D < 0: {count_D_neg}")
    print(f"Количество уравнений с одним корнем: {count_one_root}")
    print(f"Количество уравнений, где наибольший корень = 0: {count_max_x_zero}")

count_task()
