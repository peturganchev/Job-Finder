"""Deterministic skill coverage: one canonical skill set decides matched vs missing."""
import re
from typing import Any, Dict, Iterable, List, Tuple

MODULE_SKILLS: Dict[str, List[str]] = {
    "sk_p1": ["Prompt Engineering", "Context Engineering"],
    "sk_p2": ["Python", "Pydantic"],
    "sk_p3": ["LLM APIs"],
    "sk_p4": ["LangChain"],
    "sk_p5": ["Agentic Patterns", "Agent Reflection", "Agent Planning", "Multi-Agent"],
    "sk_p6": ["Function Calling", "Tool Calling"],
    "sk_p7": ["CrewAI", "Multi-Agent"],
    "sk_p8": ["Event-Driven Architecture", "Human-in-the-Loop"],
    "sk_p9": ["MCP", "Model Context Protocol"],
    "sk_p10": ["LangGraph", "Agent Memory"],
    "sk_p11": ["LLM Evaluation", "Evals"],
    "sk_p12": ["RAG", "Advanced RAG", "Unstructured Data"],
}

ALIASES = {
    "k8s": "kubernetes",
    "js": "javascript",
    "ts": "typescript",
    "llm": "large language models",
    "llms": "large language models",
    "gcp": "google cloud",
    "retrieval augmented generation": "rag",
    "postgres": "postgresql",
    "node js": "nodejs",
    "ml": "machine learning",
}
FILLER = {"and", "with", "experience", "knowledge", "of", "in", "using", "skills", "the", "a", "for"}
_ALIAS_ORDER = sorted(ALIASES.items(), key=lambda kv: -len(kv[0]))


def _normalize(text: str) -> str:
    t = re.sub(r"[^\w\s+#]", " ", str(text).lower().replace("&", " "))
    t = re.sub(r"\s+", " ", t).strip()
    for alias, target in _ALIAS_ORDER:
        t = re.sub(rf"(?<!\S){re.escape(alias)}(?!\S)", target, t)
    return t


def _tokens(text: str) -> frozenset:
    return frozenset(w for w in _normalize(text).split() if w not in FILLER)


def skill_matches(item: str, canonical: Iterable[str]) -> bool:
    a = _tokens(item)
    if not a:
        return False
    for c in canonical:
        b = _tokens(c)
        if b and (a <= b or b <= a):
            return True
    return False


def _dedupe(items: Iterable[Any]) -> List[str]:
    seen, out = set(), []
    for s in items:
        if not isinstance(s, str) or not s.strip():
            continue
        k = s.strip().lower()
        if k not in seen:
            seen.add(k)
            out.append(s.strip())
    return out


def canonical_skills(profile: Dict[str, Any], roadmap_progress: Dict[str, Any]) -> List[str]:
    profile = profile or {}
    base = profile if "current_skills" in profile or "name" in profile else profile.get("candidate", profile)
    skills: List[Any] = list(base.get("current_skills") or [])
    for key, tags in MODULE_SKILLS.items():
        if (roadmap_progress or {}).get(key) is True:
            skills.extend(tags)
    return _dedupe(skills)


def reconcile(matched: List[str], missing: List[str], canonical: List[str]) -> Tuple[List[str], List[str]]:
    if not canonical:
        return matched, missing
    matched, missing = matched or [], missing or []
    new_matched = _dedupe(s for s in list(matched) + list(missing) if isinstance(s, str) and skill_matches(s, canonical))
    keys = {s.lower() for s in new_matched}
    new_missing = [s for s in _dedupe(missing) if not skill_matches(s, canonical) and s.lower() not in keys]
    return new_matched, new_missing
