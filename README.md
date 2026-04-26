# Fingate

A personal finance and investment management web application. Three-tier architecture: React frontend, Node.js/Express API, Python/FastAPI microservice, and MongoDB.

## Tech stack

- **Frontend** - React 19, Vite, Tailwind CSS v4, Recharts
- **Backend** - Node.js, Express 5, Mongoose, JWT auth
- **ML service** - Python 3.12, FastAPI, scikit-learn, hmmlearn, pandas
- **Database** - MongoDB

## Prerequisites

- Node.js 18 or newer
- Python 3.12
- MongoDB 6+ (local install or running service)

## Quick start

```bash
git clone <repository-url>
cd app
```

### 1. Install dependencies

```bash
# Backend
cd backend
npm install

# Frontend
cd ../frontend
npm install

# ML service
cd ../ml-service
python -m venv venv
venv\Scripts\activate            # Windows
# source venv/bin/activate       # macOS / Linux
pip install -r requirements.txt
```

### 2. Configure environment

Copy each `.env.example` to `.env` and fill in the required values:

```bash
cp backend/.env.example     backend/.env
cp frontend/.env.example    frontend/.env
cp ml-service/.env.example  ml-service/.env
```

Required variables in `backend/.env`:

| Variable          | Description                                              |
| ----------------- | -------------------------------------------------------- |
| `MONGO_URI`       | MongoDB connection string (`mongodb+srv://abhijoshi1811_db_user:Abhay_123uk@cluster0.frg9neq.mongodb.net/`) for MongoDB Atlas (Recommended) |
| `MONGO_URI`       | MongoDB connection string (`mongodb://localhost:27017/fingate` for local) |
| `JWT_SECRET`      | Random string, 32+ characters                            |
| `ML_SERVICE_URL`  | `http://localhost:8002` for local development            |
| `FRONTEND_URL`    | `http://localhost:5173` for local development            |

### 3. Start MongoDB

```bash
net start MongoDB                            # Windows
# brew services start mongodb-community      # macOS
# sudo systemctl start mongod                # Linux
```

### 4. Run the services

Open four terminals and start each in this order:

```bash
# Terminal 1 - ML service (port 8002)
cd ml-service
venv\Scripts\python -m uvicorn main:app --port 8002

# Terminal 2 - Backend (port 5000)
cd backend
npm run dev

# Terminal 3 - Frontend (port 5173)
cd frontend
npm run dev
```

### 5. Seed demo users

Run once after MongoDB is up and the backend has connected:

```bash
cd backend
node seed.js
```

Open <http://localhost:5173> and sign in with any demo account (password `Password123`):

- `alice@demo.com`
- `bob@demo.com`
- `dan@demo.com`
- `carol@demo.com`

## Production build

```bash
# Frontend - outputs to frontend/dist
cd frontend
npm run build

# Backend - production mode
cd backend
NODE_ENV=production npm start

# ML service - production mode
cd ml-service
venv\Scripts\python -m uvicorn main:app --host 0.0.0.0 --port 8002
```

## Testing

The project includes three test suites covering the backend, frontend, and ML service.

### Backend - Jest (34 unit tests)

```bash
cd backend
npm test
```

Covers the budget engine: 3-layer investable check, debt avalanche calculation, financial health score, 50/30/20 rule, emergency fund logic.

### ML service - pytest (177 unit tests)

```bash
cd ml-service
venv\Scripts\activate
pip install -r requirements-dev.txt   # one-time, installs pytest
pytest
```

Covers the allocation engine (constraints, blending, normalisation), security selection (3-factor scoring, position sizing, Conservative crypto filter), and the risk engine (dual-score, validation).

### Frontend - Playwright (96 end-to-end tests)

End-to-end tests need MongoDB, the backend, the ML service, and the frontend dev server all running, plus the demo users seeded (see *Quick start* steps 3–5).

```bash
cd frontend
npx playwright install     # one-time, downloads browser binaries
npm test                   # runs all 96 tests, headed mode
```

Other modes:

```bash
npm run test:headed        # show browser windows during the run
npm run test:ui            # interactive Playwright UI runner
npm run test:report        # open the HTML report after a run
```

Covers all four user personas (Alice / Bob / Dan / Carol) across every page: authentication, the 6-step onboarding wizard, dashboard, investments (locked + unlocked states), strategy comparison, savings, profile, and full navbar navigation.

## Project layout

```
app/
├── backend/        Express API (port 5000)
├── frontend/       React + Vite SPA (port 5173)
└── ml-service/     FastAPI microservice (port 8002)
```

## Demo accounts

All four demo accounts use password `Password123`. Each one exercises a different branch of the product:

| Email | Profile | What it shows |
|---|---|---|
| `alice@demo.com` | Aggressive | 23, no debt - full unlocked investor flow with growth allocation |
| `bob@demo.com` | Moderate | 38, low-interest mortgage - invests alongside debt repayment |
| `dan@demo.com` | Moderate | 34, £28k credit-card debt at 22% - locked at the high-interest debt phase |
| `carol@demo.com` | Conservative | 54, debt-free pre-retiree - cautious bond-heavy allocation |
