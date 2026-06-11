# WhatsApp Grocery Store

A comprehensive WhatsApp-based grocery ordering system built with Node.js, Express, MongoDB, and the `@whiskeysockets/baileys` library. This project allows customers to order groceries through WhatsApp, routes orders to nearby registered shops, and provides an admin dashboard for overall management.

## Table of Contents
- [Features](#features)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Usage](#usage)
- [WhatsApp Bot Commands](#whatsapp-bot-commands)
  - [Customer Commands](#customer-commands)
  - [Shop/Store Commands](#shopstore-commands)
  - [Admin Commands](#admin-commands)
- [Project Structure](#project-structure)

## Features
* **Customer Ordering via WhatsApp**: Customers can register, list grocery items directly in chat, and share their location for delivery.
* **Shop Management**: Shop owners can register their stores, receive broadcasted local orders, and accept/complete/cancel them via WhatsApp commands.
* **Admin Controls**: System administrators can monitor orders, view statistics, and get daily reports.
* **Frontend Dashboard**: A React + Vite based admin dashboard to initialize sessions, pair devices via QR/number, and monitor active WhatsApp bot sessions.
* **Robust Session Management**: Prevents process conflicts with lock files, securely manages WhatsApp authentication keys, and auto-restores active sessions on restart.

## Architecture
- **Backend Framework**: Node.js + Express.js
- **Database**: MongoDB (via Mongoose)
- **WhatsApp API**: `@whiskeysockets/baileys`
- **Frontend Admin**: React + Vite + React Router (served statically via Express)
- **Logger**: Pino

## Prerequisites
- **Node.js** (v18 or higher recommended)
- **MongoDB** instance (local or Atlas)
- WhatsApp Account (for the bot to link to)

## Installation

1. **Clone and Install Backend Dependencies**
   ```bash
   git clone <repository-url>
   cd Wp
   npm install
   ```

2. **Configure Environment Variables**
   Create a `.env` file in the root directory:
   ```env
   PORT=20921
   MONGODB_URI=your_mongodb_connection_string
   ADMIN_PASSWORD=grocery2024
   ```

3. **Install and Build Frontend**
   ```bash
   cd frontend
   npm install
   npm run build
   cd ..
   ```

## Usage

1. **Start the Server**
   ```bash
   npm start
   # or node server.js
   ```
2. **Access the Dashboard**
   Open your browser and navigate to `http://localhost:20921/grocery-admin`
3. **Connect WhatsApp**
   Use the dashboard to create a session and connect your WhatsApp account using the QR code or Phone Number pairing.

## WhatsApp Bot Commands

### Customer Commands
* **Registration**: Just start chatting with the bot. It will prompt for your name and contact number.
* **Ordering**: Type the list of items you want (e.g., `1kg sugar, 2 litre oil`). The bot automatically parses the items.
* **Share Location**: After ordering, share your WhatsApp live/current location pin, or type your address.
* `status <OrderID>` / `track <OrderID>` - Track an order's status.
* `history` - View recent order history.

### Shop/Store Commands
* `register <Shop Name>` - Register a new shop to start receiving orders.
* `accept <OrderID>` - Accept a pending order.
* `complete <OrderID>` - Mark an accepted order as completed/delivered.
* `cancel <OrderID>` - Cancel an accepted/pending order.
* `pending` - View pending orders.
* `myorders` - View your active (accepted) orders.
* `today` - View orders accepted today.

### Admin Commands
*(Must be prefixed with `/admin ` and sent by authorized admin numbers or group)*
* `/admin orders` - Total orders count.
* `/admin pending` - Pending orders count.
* `/admin accepted` - Accepted orders count.
* `/admin completed` - Completed orders count.
* `/admin cancelled` - Cancelled orders count.
* `/admin shops` - Total registered shops.
* `/admin customers` - Total registered customers.
* `/admin report` - View today's detailed report.
* `/admin stats` - View overall system stats.

## Project Structure

```
Wp/
├── frontend/                # React Vite Dashboard
│   ├── src/
│   ├── package.json
│   └── vite.config.js
├── src/
│   ├── database/            # MongoDB Connection
│   ├── handlers/            # Message Handlers (Customer, Shop, Admin)
│   ├── models/              # Mongoose Schemas (Cart, Config, Customer, Order, Shop)
│   ├── routes/              # Express Routes (Dashboard API)
│   ├── services/            # Core Business Logic (Order Creation, Broadcasting)
│   └── utils/               # Utilities (Product Parsing)
├── sessions/                # Baileys Session Auth Keys
├── server.js                # Express Application & WhatsApp Socket Initialization
├── package.json             # Backend Dependencies
└── .env                     # Environment Variables
```
