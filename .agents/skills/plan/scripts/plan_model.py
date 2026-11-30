"""声明式计划的数据模型（pydantic v2）：计划文件只声明数据，不执行任意逻辑。"""

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class Evidence(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class File(Evidence):
    kind: Literal["file"] = "file"
    path: NonEmptyStr


class Lines(Evidence):
    kind: Literal["lines"] = "lines"
    path: NonEmptyStr
    start: int = Field(ge=1)
    end: int | None = Field(default=None, ge=1)
    quote: NonEmptyStr | None = None

    @model_validator(mode="after")
    def validate_range(self) -> "Lines":
        if self.end is not None and self.end < self.start:
            raise ValueError("end 必须 >= start")
        return self


class Contains(Evidence):
    kind: Literal["contains"] = "contains"
    path: NonEmptyStr
    quote: NonEmptyStr


class Symbol(Evidence):
    kind: Literal["symbol"] = "symbol"
    path: NonEmptyStr
    quote: NonEmptyStr


class Package(Evidence):
    kind: Literal["package"] = "package"
    name: NonEmptyStr
    version: NonEmptyStr | None = None
    manifest: NonEmptyStr = "package.json"


EvidenceKind = Annotated[
    Union[File, Lines, Contains, Symbol, Package],
    Field(discriminator="kind"),
]


class Claim(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    statement: NonEmptyStr
    evidence: list[EvidenceKind] = Field(default_factory=list)
    id: NonEmptyStr | None = None
    needs_human: bool = False

    @model_validator(mode="after")
    def check_evidence_or_human(self) -> "Claim":
        if not self.evidence and not self.needs_human:
            raise ValueError("断言必须提供证据，或标记 needs_human")
        return self


class Plan(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    goal: NonEmptyStr
    markdown: NonEmptyStr
    claims: list[Claim] = Field(default_factory=list)
    meta: dict = Field(default_factory=dict)
