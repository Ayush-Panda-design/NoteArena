from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parents[3] / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    ingest_port: int = 8000
    api_origin: str = "http://localhost:4000"
    database_url: str = "postgresql://notearena:notearena@localhost:5432/notearena"
    gemini_api_key: str = ""
    gemini_api_keys: str = ""
    gemini_generation_model: str = "gemini-2.5-flash"
    gemini_embedding_model: str = "text-embedding-004"

    max_upload_mb: int = 20
    chunk_size: int = 800
    chunk_overlap: int = 100
    embedding_batch_size: int = 32
    embedding_dimensions: int = 768

    def get_gemini_api_keys(self) -> list[str]:
        keys: list[str] = []
        if self.gemini_api_key.strip():
            keys.append(self.gemini_api_key.strip())
        for raw in self.gemini_api_keys.split(","):
            trimmed = raw.strip()
            if trimmed and trimmed not in keys:
                keys.append(trimmed)
        return keys


settings = Settings()
