CREATE DATABASE IF NOT EXISTS pharmacy_pickup_db;
USE pharmacy_pickup_db;

-- 1. Users Table (Authentication & Roles)
CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(20),
  role ENUM('patient', 'pharmacist') NOT NULL DEFAULT 'patient',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Medicines Table (CRUD Entity 1)
CREATE TABLE IF NOT EXISTS medicines (
  medicine_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  category VARCHAR(60) NOT NULL,
  dosage VARCHAR(50),
  price DECIMAL(10, 2) NOT NULL CHECK (price >= 0),
  stock_quantity INT NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
  expiry_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 3. Pickup Requests Table (CRUD Entity 2)
CREATE TABLE IF NOT EXISTS pickup_requests (
  request_id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  medicine_id INT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  pickup_time VARCHAR(50) NOT NULL,
  prescription_ref VARCHAR(100),
  notes TEXT,
  status ENUM('Pending', 'Preparing', 'Ready for Pickup', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_requests_patient
    FOREIGN KEY (patient_id) REFERENCES users(user_id) ON DELETE CASCADE,
  CONSTRAINT fk_requests_medicine
    FOREIGN KEY (medicine_id) REFERENCES medicines(medicine_id) ON DELETE CASCADE
);

-- Sample Medicines (In Stock, Low Stock <= 10, and Out of Stock = 0)
INSERT INTO medicines (name, category, dosage, price, stock_quantity, requires_prescription, expiry_date) VALUES
('Paracetamol 500mg', 'Pain Relief', '500mg Tablet (Pack of 20)', 120.00, 60, FALSE, '2028-06-30'),
('Ibuprofen 400mg', 'Pain Relief', '400mg Tablet (Pack of 10)', 240.00, 35, FALSE, '2028-02-15'),
('Amoxicillin 250mg', 'Antibiotics', '250mg Capsule (Pack of 15)', 480.00, 18, TRUE, '2027-11-20'),
('Azithromycin 500mg', 'Antibiotics', '500mg Tablet (Pack of 3)', 750.00, 6, TRUE, '2027-08-10'),
('Cetirizine 10mg', 'Allergy', '10mg Tablet (Pack of 10)', 180.00, 9, FALSE, '2028-04-25'),
('Omeprazole 20mg', 'Digestive Health', '20mg Capsule (Pack of 14)', 320.00, 28, FALSE, '2028-01-12'),
('Metformin 500mg', 'Diabetes Care', '500mg Tablet (Pack of 30)', 410.00, 0, TRUE, '2027-12-01'),
('Vitamin C 1000mg', 'Vitamins', '1000mg Effervescent (Tube of 10)', 650.00, 0, FALSE, '2027-09-15');