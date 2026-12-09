from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.routes import ai, analytics, lab, transactions
from app.seed import ensure_seeded
from app.services.websocket_manager import ws_manager

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        ensure_seeded(db)
    finally:
        db.close()
    yield
    lab.lab_controller.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Transaction-Id",
        "X-Challenge-Nonce",
        "X-Server-Timestamp",
        "X-Salt-Sequence",
    ],
)

app.include_router(transactions.router)
app.include_router(analytics.router)
app.include_router(ai.router)
app.include_router(lab.router)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "FraudWatch Backend",
        "active_ws_clients": ws_manager.active_count,
    }


@app.websocket("/ws/transactions")
async def transactions_websocket(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            # Keep connection open; ignore client keepalive pings cleanly
            _ = await websocket.receive_text()
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)
