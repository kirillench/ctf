import tkinter as tk
from tkinter import filedialog, messagebox
import os
import struct

# алгоритмы кодирования
def rle_encode(data):
    if not data:
        return b""
    result = bytearray()
    current = data[0]
    count = 1
    for byte in data[1:]:
        if byte == current and count < 255:
            count += 1
        else:
            result.extend(struct.pack('B', count))
            result.append(current)
            current = byte
            count = 1
    result.extend(struct.pack('B', count))
    result.append(current)
    return bytes(result)

def xor_encode(data, key):
    return bytes(b ^ key for b in data)

def shift_bytes(data, shift):
    return bytes((b + shift) % 256 for b in data)

def invert_bits(data):
    return bytes(~b & 0xFF for b in data)

def simple_substitution(data):
    table = [(i + 128) % 256 for i in range(256)]
    return bytes(table[b] for b in data)

class FileEncoderApp:
    def __init__(self):
        self.window = tk.Tk()
        self.window.title("File Encoder")
        self.window.geometry("750x700")
        self.window.configure(bg='#2c3e50')
        
        self.file_path = ""
        self.selected_algos = []
        self.status_text = ""
        
        self.setup_ui()
    
    def setup_ui(self):

        title_label = tk.Label(
            self.window,
            text="FILE ENCODER",
            font=("Arial", 32, "bold"),
            fg="white",
            bg='#2c3e50'
        )
        title_label.pack(pady=20)
        
        path_frame = tk.Frame(self.window, bg='#2c3e50')
        path_frame.pack(pady=10)
        
        tk.Label(
            path_frame,
            text="File path:",
            font=("Arial", 14),
            fg="white",
            bg='#2c3e50'
        ).pack(side=tk.LEFT, padx=5)
        
        self.path_entry = tk.Entry(
            path_frame,
            width=50,
            font=("Arial", 12)
        )
        self.path_entry.pack(side=tk.LEFT, padx=5)
        
        browse_btn = tk.Button(
            path_frame,
            text="Browse",
            command=self.browse_file,
            font=("Arial", 10)
        )
        browse_btn.pack(side=tk.LEFT, padx=5)
        
        main_frame = tk.Frame(self.window, bg='#2c3e50')
        main_frame.pack(pady=20)
        
        left_frame = tk.Frame(main_frame, bg='#2c3e50')
        left_frame.pack(side=tk.LEFT, padx=20)
        
        tk.Label(
            left_frame,
            text="Available Algorithms:",
            font=("Arial", 16),
            fg="white",
            bg='#2c3e50'
        ).pack(anchor=tk.W, pady=(0, 10))
        
        self.available_listbox = tk.Listbox(
            left_frame,
            width=25,
            height=10,
            font=("Arial", 11),
            selectmode=tk.SINGLE,
            bg='#34495e',
            fg='white'
        )
        self.available_listbox.pack()
        
        algo_names = [
            "RLE Encoding",
            "Inversion bit",
            "XOR Encoding",
            "Byte Shift",
            "Simple Substitution"
        ]
        
        for algo in algo_names:
            self.available_listbox.insert(tk.END, algo)
        
        order_btn_frame = tk.Frame(main_frame, bg='#2c3e50')
        order_btn_frame.pack(side=tk.LEFT, padx=10)
        
        add_btn = tk.Button(
            order_btn_frame,
            text="→",
            command=self.add_algorithm,
            font=("Arial", 12, "bold"),
            width=3
        )
        add_btn.pack(pady=10)
        
        remove_btn = tk.Button(
            order_btn_frame,
            text="←",
            command=self.remove_algorithm,
            font=("Arial", 12, "bold"),
            width=3
        )
        remove_btn.pack(pady=10)
        
        up_btn = tk.Button(
            order_btn_frame,
            text="↑",
            command=self.move_up,
            font=("Arial", 12, "bold"),
            width=3
        )
        up_btn.pack(pady=10)
        
        down_btn = tk.Button(
            order_btn_frame,
            text="↓",
            command=self.move_down,
            font=("Arial", 12, "bold"),
            width=3
        )
        down_btn.pack(pady=10)
        
        right_frame = tk.Frame(main_frame, bg='#2c3e50')
        right_frame.pack(side=tk.LEFT, padx=20)
        
        tk.Label(
            right_frame,
            text="Processing Order:",
            font=("Arial", 16),
            fg="white",
            bg='#2c3e50'
        ).pack(anchor=tk.W, pady=(0, 10))
        
        self.selected_listbox = tk.Listbox(
            right_frame,
            width=25,
            height=10,
            font=("Arial", 11),
            selectmode=tk.SINGLE,
            bg='#34495e',
            fg='white'
        )
        self.selected_listbox.pack()
        
        self.available_listbox.selection_clear(0, tk.END)
        self.available_listbox.selection_set(0)
        self.add_algorithm()
        self.available_listbox.selection_clear(0, tk.END)
        self.available_listbox.selection_set(4)
        self.add_algorithm()
        
        params_frame = tk.Frame(self.window, bg='#2c3e50')
        params_frame.pack(pady=20)
        
        tk.Label(
            params_frame,
            text="Parameters:",
            font=("Arial", 16),
            fg="white",
            bg='#2c3e50'
        ).pack(anchor=tk.W, pady=(0, 10))
        
        shift_frame = tk.Frame(params_frame, bg='#2c3e50')
        shift_frame.pack(anchor=tk.W, padx=20, pady=5)
        
        tk.Label(
            shift_frame,
            text="Shift value:",
            font=("Arial", 12),
            fg="white",
            bg='#2c3e50'
        ).pack(side=tk.LEFT)
        
        self.shift_entry = tk.Entry(
            shift_frame,
            width=10,
            font=("Arial", 12)
        )
        self.shift_entry.pack(side=tk.LEFT, padx=10)
        self.shift_entry.insert(0, "0")
        
        xor_frame = tk.Frame(params_frame, bg='#2c3e50')
        xor_frame.pack(anchor=tk.W, padx=20, pady=5)
        
        tk.Label(
            xor_frame,
            text="XOR key:",
            font=("Arial", 12),
            fg="white",
            bg='#2c3e50'
        ).pack(side=tk.LEFT)
        
        self.xor_entry = tk.Entry(
            xor_frame,
            width=10,
            font=("Arial", 12)
        )
        self.xor_entry.pack(side=tk.LEFT, padx=10)
        self.xor_entry.insert(0, "0")
        
        self.encode_btn = tk.Button(
            self.window,
            text="ENCODE",
            command=self.process_file,
            font=("Arial", 24, "bold"),
            bg='#4682b4',
            fg="white",
            width=15,
            height=2
        )
        self.encode_btn.pack(pady=20)
        
        self.status_label = tk.Label(
            self.window,
            text="",
            font=("Arial", 10),
            fg="yellow",
            bg='#2c3e50',
            wraplength=700,
            justify=tk.LEFT
        )
        self.status_label.pack()

        footer_label = tk.Label(
            self.window,
            text="Press Enter to encode | Press Esc to exit",
            font=("Arial", 10),
            fg="#aaaaaa",
            bg='#2c3e50'
        )
        footer_label.pack(pady=10)
        
        self.window.bind('<Return>', lambda e: self.process_file())
        self.window.bind('<Escape>', lambda e: self.window.destroy())
        
        self.encode_btn.bind('<Enter>', lambda e: self.encode_btn.config(bg='#5a96c7'))
        self.encode_btn.bind('<Leave>', lambda e: self.encode_btn.config(bg='#4682b4'))
    
    def add_algorithm(self):
        selected = self.available_listbox.curselection()
        if selected:
            algo = self.available_listbox.get(selected[0])
            if algo not in self.selected_listbox.get(0, tk.END):
                self.selected_listbox.insert(tk.END, algo)
    
    def remove_algorithm(self):
        selected = self.selected_listbox.curselection()
        if selected:
            self.selected_listbox.delete(selected[0])
    
    def move_up(self):
        selected = self.selected_listbox.curselection()
        if selected and selected[0] > 0:
            index = selected[0]
            algo = self.selected_listbox.get(index)
            self.selected_listbox.delete(index)
            self.selected_listbox.insert(index - 1, algo)
            self.selected_listbox.selection_set(index - 1)
    
    def move_down(self):
        selected = self.selected_listbox.curselection()
        if selected and selected[0] < self.selected_listbox.size() - 1:
            index = selected[0]
            algo = self.selected_listbox.get(index)
            self.selected_listbox.delete(index)
            self.selected_listbox.insert(index + 1, algo)
            self.selected_listbox.selection_set(index + 1)
    
    def browse_file(self):
        filename = filedialog.askopenfilename()
        if filename:
            self.path_entry.delete(0, tk.END)
            self.path_entry.insert(0, filename)
    
    def process_file(self):
        file_path = self.path_entry.get().strip()
        
        if not file_path:
            self.show_status("Error: Please enter file path!", "red")
            return
        
        if not os.path.exists(file_path):
            self.show_status("Error: File does not exist!", "red")
            return
        
        selected_names = list(self.selected_listbox.get(0, tk.END))
        if not selected_names:
            self.show_status("Error: Select at least one algorithm!", "red")
            return

        try:
            with open(file_path, 'rb') as f:
                file_data = f.read()
        except:
            self.show_status("Error: Cannot read file!", "red")
            return
        
        if not file_data:
            self.show_status("File is empty!", "yellow")
            return
        
        self.show_status(f"Processing {len(file_data)} bytes...", "yellow")
        self.window.update()

        try:
            shift_val = int(self.shift_entry.get())
        except:
            shift_val = 0
        
        try:
            xor_key = int(self.xor_entry.get()) % 256
        except:
            xor_key = 0

        algo_mapping = {
            "RLE Encoding": 0,
            "Bit Inversion": 1,
            "XOR Encoding": 2,
            "Byte Shift": 3,
            "Simple Substitution": 4
        }
        
        selected_indices = [algo_mapping[name] for name in selected_names]
        
        processed = file_data
        for algo_idx in selected_indices:
            if algo_idx == 0:
                processed = rle_encode(processed)
            elif algo_idx == 1:
                processed = invert_bits(processed)
            elif algo_idx == 2:
                processed = xor_encode(processed, xor_key)
            elif algo_idx == 3:
                processed = shift_bytes(processed, shift_val)
            elif algo_idx == 4:
                processed = simple_substitution(processed)
        
        output_path = file_path + ".encoded"
        try:
            with open(output_path, 'wb') as f:
                f.write(processed)
        except:
            self.show_status("Error: Cannot save result!", "red")
            return

        info_path = output_path + ".info.txt"
        with open(info_path, 'w', encoding='utf-8') as f:
            f.write("File encoding report\n")
            f.write("====================\n")
            f.write(f"Original file: {file_path}\n")
            f.write(f"Original size: {len(file_data)} bytes\n")
            f.write(f"Result file: {output_path}\n")
            f.write(f"Result size: {len(processed)} bytes\n")
            f.write("Processing order:\n")
            
            for i, name in enumerate(selected_names, 1):
                f.write(f"  {i}. {name}\n")
            
            f.write("\nParameters:\n")
            f.write(f"  - Shift value: {shift_val}\n")
            f.write(f"  - XOR key: {xor_key}\n")

        msg = f"Encoded successfully!\n"
        msg += f"Original size: {len(file_data)} bytes\n"
        msg += f"Result size: {len(processed)} bytes\n"
        msg += f"Saved to: {output_path}\n"
        msg += f"Info file: {info_path}"
        
        self.show_status(msg, "green")

        if messagebox.askyesno("Success", "Encoding complete!\nShow info file?"):
            with open(info_path, 'r', encoding='utf-8') as f:
                content = f.read()
            messagebox.showinfo("Encoding Report", content)
    
    def show_status(self, message, color):
        colors = {
            "red": "#ff4444",
            "green": "#44ff44",
            "yellow": "#ffff44"
        }
        self.status_label.config(text=message, fg=colors.get(color, "yellow"))
    
    def run(self):
        self.window.mainloop()

if __name__ == "__main__":
    app = FileEncoderApp()
    app.run()