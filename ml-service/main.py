"""fastapi entry point for the ml service."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.risk import router as risk_router
from routes.investment import router as investment_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    """startup and shutdown hook."""
    yield


app = FastAPI(
    title="Fingate ML Service",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:5000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(risk_router, prefix="/api/v1/risk", tags=["Risk"])
app.include_router(investment_router, prefix="/api/v1/investment", tags=["Investment"])


@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok"}
