DEPLOYMENT LINK :
https://orderpulse-ajk8.onrender.com/

For sample login use:
EMAIL:kovvurulikithasa12@gmail.com
PASSWORD:Likki 2006



# OrderPulse – Smart Order Tracking & Management System

OrderPulse is an independent, full-stack order tracking and management web application built with **HTML5**, **CSS3**, **ES6+ JavaScript**, and **Supabase** (PostgreSQL, Row Level Security, RPCs, and Authentication).

---

## 1. Implemented Features

- **Landing / Home Page (`index.html`)**
  - Responsive navigation bar (`Home`, `Track Order`, `Admin Login ->`) with mobile drawer menu.
  - Hero section featuring the `SMART ORDER MANAGEMENT` badge, split-color headline, custom package/route SVG illustration, prominent floating tracking card (`e.g. ORD-10295`), 4-stage visual progress bar, and `"Track. Shop. Smile."` tagline.
  - Client-side Order ID validation and direct navigation to the tracking page.

- **Customer Order Tracking Page (`track.html`)**
  - Account-free lookup using a unique Order ID via the `get_public_order_tracking` Supabase RPC.
  - Fresh database retrieval on every page load, search, or **Refresh Status** click.
  - Displays Order Information (`order_id`, `customer_name`, `order_date`, `expected_delivery_date`, `current_status`), responsive 6-stage progress stepper (`Order Placed` → `Confirmed` → `Processing` → `Shipped` → `Out for Delivery` → `Delivered`, plus `Cancelled` terminal banner), Order Details (product image with fallback, quantity, total amount, masked city/region shipping destination), and chronological Order Status History timeline.
  - Never exposes `customer_email`, full `shipping_address`, or admin UUIDs.
  - Displays `"We couldn't find an order with this ID. Please check your Order ID and try again."` for unknown IDs.

- **Administrator Authentication (`admin/login.html`)**
  - Email + password login backed by Supabase Auth (`signInWithPassword`), with password visibility toggle, input validation, loading states, and session persistence.
  - Verifies the user against `public.admin_profiles` via RLS; non-admin users are immediately signed out and denied access.

- **Administrator Dashboard (`admin/dashboard.html`)**
  - Protected route guard that verifies session and admin profile before revealing dashboard content.
  - 5 KPI summary cards (`Total Orders`, `Pending Orders`, `Processing`, `Shipped Orders`, `Delivered`).
  - Searchable (Order ID & customer name) and status-filterable orders table.
  - **Order Details & Status Update Drawer**: view full order info, inspect status history, change status across all 7 supported statuses, attach an optional update message, and save atomically via `admin_update_order_status` RPC with idempotency & duplicate-submission prevention.
  - **Create New Order Modal**: create new orders with initial status history directly in Supabase via `admin_create_order`.

---

## 2. Project File Structure

```
OrderPulse/
├── .env.example              # Environment variable template
├── .gitignore
├── package.json
├── server.js                 # Zero-dependency Node server (static files + safe /env.js)
├── index.html                # Home page
├── track.html                # Customer order tracking page
├── admin/
│   ├── login.html            # Admin login page
│   └── dashboard.html        # Protected admin dashboard
├── css/
│   ├── variables.css         # Theme tokens & palette
│   ├── base.css              # Shared components, navbar, badges, buttons, toasts
│   ├── home.css              # Home page hero, card, 4-step strip, waves
│   ├── track.css             # Tracking page stepper, details, timeline
│   └── admin.css             # Login, KPI cards, table, drawer/modals
├── js/
│   ├── config.example.js     # Optional fallback config for non-Node static hosting
│   ├── constants.js          # Statuses, validation, formatting, filtering helpers
│   ├── supabaseClient.js     # Supabase JS client initialization
│   ├── ui.js                 # Navbar toggle, toast notifications, escaping, URLs
│   ├── home.js               # Home page form validation & redirect
│   ├── track.js              # Customer tracking RPC fetch & rendering
│   ├── adminAuth.js          # Admin sign-in, session verification, sign-out
│   └── adminDashboard.js     # Admin KPIs, table, status update & create order logic
├── supabase/
│   ├── schema.sql            # Tables, constraints, indexes, triggers, RLS, RPCs
│   └── seed.sql              # Clearly marked demo records for testing
└── tests/
    ├── constants.test.js     # Unit tests for validation & helpers
    ├── server.test.js        # Server routing, headers, and security tests
    └── schema.test.js        # Static verification of SQL schema, RLS, and RPCs
```

---

## 3. Supabase Setup Instructions (Isolated Project)

1. Go to [Supabase](https://supabase.com/) and create a **brand-new, dedicated project** exclusively for **OrderPulse**. Do not reuse any other project's database.
2. Open **SQL Editor** in your OrderPulse Supabase dashboard and run the complete contents of [`supabase/schema.sql`](supabase/schema.sql).
3. *(Optional for testing)* Run [`supabase/seed.sql`](supabase/seed.sql) in the SQL Editor to insert clearly labeled demo orders (`ORD-10295` through `ORD-10301`).
4. Create an administrator account:
   - Go to **Authentication → Users → Add user** (create a user with email + password, and check **Auto Confirm User**).
   - Copy the new user's **User UID** (`UUID`).
   - Run the following SQL in the **SQL Editor** (replace `<USER_UUID>` and `<Admin Name>`):
     ```sql
     INSERT INTO public.admin_profiles (id, full_name, role)
     VALUES ('<USER_UUID>', '<Admin Name>', 'admin');
     ```

---

## 4. Required Environment Configuration

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
   *(On Windows PowerShell: `Copy-Item .env.example .env`)*
2. In your OrderPulse Supabase dashboard, go to **Project Settings → API** and fill in `.env`:
   ```env
   PORT=3000
   SUPABASE_URL=https://your-orderpulse-project-id.supabase.co
   SUPABASE_ANON_KEY=your-orderpulse-supabase-anon-public-key
   ```
3. **Security rule**: Never place your Supabase `service_role` key in `.env` for frontend exposure or in any frontend JS file. `server.js` only exposes `SUPABASE_URL` and `SUPABASE_ANON_KEY` via `/env.js`.

---

## 5. Running the Application Locally

Requires Node.js 18+ (no `npm install` needed):

```bash
npm start
```

Then open:
- **Home Page**: `http://localhost:3000/`
- **Track Order Page**: `http://localhost:3000/track`
- **Admin Login**: `http://localhost:3000/admin/login`
- **Admin Dashboard**: `http://localhost:3000/admin/dashboard`

Run automated unit & security tests:

```bash
npm test
```

---

## 6. Testing Instructions (Customer & Admin Workflows)

### Customer Workflow
1. Open `http://localhost:3000/`.
2. Enter `ORD-10295` (if seeded) and click **Track Order**.
3. Verify the Order Information, 6-stage progress stepper (`Shipped` highlighted in teal with checkmarks on earlier stages), Order Details (note that email and full street address are hidden), and Status History timeline.
4. Try an invalid/non-existent ID such as `ORD-99999` and verify the exact error message appears:
   `"We couldn't find an order with this ID. Please check your Order ID and try again."`

### Admin Workflow & Live Sync
1. Click **Admin Login** in the navbar (or visit `/admin/login`).
2. Sign in with the Supabase Auth user you added to `public.admin_profiles`.
3. Verify the 5 overview summary cards and searchable/filterable orders table load.
4. Search for `ORD-10295`, click **View / Update**, change the status to `Out for Delivery`, enter a message (e.g., `"Loaded onto local delivery van."`), and click **Save Status Update**.
5. Verify the status updates in the drawer history and dashboard table, and verify clicking **Save Status Update** again with the same status/message does not create a duplicate history entry.
6. Return to the customer tracking page for `ORD-10295` and refresh — confirm the updated status and timestamped history entry appear immediately.
