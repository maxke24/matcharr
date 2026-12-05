from typing import Literal

from pydantic import BaseModel, Field

MediaType = Literal["movie", "tv"]


class PushKeys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class PushSubIn(BaseModel):
    endpoint: str = Field(pattern=r"^https://", max_length=1000)
    keys: PushKeys


class PushUnsubIn(BaseModel):
    endpoint: str = Field(max_length=1000)


Action = Literal["like", "superlike", "dislike", "skip", "maybe"]  # maybe = "skip for now", returns after MAYBE_RETURN


class MediaRef(BaseModel):
    tmdb_id: int
    media_type: MediaType


class OnboardIn(BaseModel):
    likes: list[MediaRef] = []
    dislikes: list[MediaRef] = []


class SwipeIn(BaseModel):
    user_id: int
    tmdb_id: int
    media_type: MediaType
    action: Action


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=200)
    password: str = Field(max_length=500)


class SettingsIn(BaseModel):
    auto_request_enabled: bool | None = None
    tv_request_mode: Literal["all", "first_season"] | None = None
    hide_partner_dislikes: bool | None = None
    include_library_items: bool | None = None
    min_year: int | None = Field(None, ge=0, le=2100)
    min_rating: float | None = Field(None, ge=0, le=10)
    languages: list[str] | None = Field(None, max_length=50)
    countries: list[str] | None = Field(None, max_length=50)
    exclude_genres: list[str] | None = Field(None, max_length=50)


class Card(BaseModel):
    tmdb_id: int
    media_type: MediaType
    title: str
    overview: str | None = None
    poster_url: str | None = None
    backdrop_url: str | None = None
    year: str | None = None
    vote_average: float | None = None
    vote_count: int | None = None
    genres: list[str] = []
    number_of_seasons: int | None = None
    trailer_key: str | None = None
    jellyseerr_status: int = 0
