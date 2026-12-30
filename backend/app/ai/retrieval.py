"""Domain knowledge base and lightweight BM25 retriever for the copilot.

The corpus encodes standard operating procedures used by the simulated emergency
operations centre. BM25 retrieval supplies grounded context and citations for
both the offline reasoning engine and the optional LLM.
"""
from __future__ import annotations

import math
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are", "be", "as",
    "at", "by", "from", "that", "this", "it", "if", "must", "should", "not", "do", "does", "into",
    "their", "they", "any", "all", "can", "may", "will", "when", "than", "then", "but", "have", "has",
}


def _tokenize(text: str) -> list[str]:
    return [t for t in _TOKEN_RE.findall(text.lower()) if len(t) > 2 and t not in _STOPWORDS]


@dataclass
class Document:
    id: str
    title: str
    category: str
    tags: list[str]
    content: str
    tokens: list[str] = field(default_factory=list)

    def __post_init__(self) -> None:
        # Repeat title and tags to give them extra weight in BM25 term frequency.
        self.tokens = _tokenize(self.content) + _tokenize(self.title) * 3 + _tokenize(" ".join(self.tags)) * 2


CORPUS: list[Document] = [
    Document(
        id="SOP-FLOOD", title="Flood Response SOP", category="Hazard playbook",
        tags=["flood", "rainfall", "tide", "drainage", "mumbai", "waterlogging"],
        content=(
            "When rainfall intensity exceeds 35 mm per hour and coincides with a high tide above 3.8 m, assume stormwater "
            "drainage is gravity-locked. Treat underpasses, subways and creek-side roads as traps, not shortcuts. "
            "Rescue-first: any incident with trapped people in water deeper than 1 m is P1 and requires a boat team, a "
            "search-and-rescue team and a medical team. Isolate electricity to inundated structures before entry. "
            "Deploy pumps only after upstream inflow is mapped. Evacuate low-lying wards with poor drainage and high "
            "social vulnerability before water enters homes. Never route evacuations through wards with severe risk; "
            "use hazard-aware A* and divert around flooded corridors. Open shelters on higher ground with medical posts, "
            "potable water and generators. Issue multilingual alerts through ward control rooms, SMS and community groups."
        ),
    ),
    Document(
        id="SOP-CYCLONE", title="Cyclone & Storm Surge SOP", category="Hazard playbook",
        tags=["cyclone", "wind", "storm surge", "coastal", "evacuation", "shelter"],
        content=(
            "Cyclone readiness scales with sustained wind and tide. At wind speeds above 90 km/h, suspend fishing, ferry "
            "and crane operations. Above 120 km/h, order phased evacuation of coastal belts and informal housing with "
            "fragile roofs. Storm surge above 4.4 m is life-threatening: move people inland at least two hours before "
            "landfall, prioritising pregnant women, children, elderly residents and people with disabilities. Pre-position "
            "search-and-rescue, medical and engineering teams inland, not on the coast. Keep shelters' structural "
            "integrity checked and generators fuelled. Expect power and telecom outages; pre-agree fallback reporting. "
            "After the eye passes, do not allow re-entry until wind speeds fall below 60 km/h and roads are cleared."
        ),
    ),
    Document(
        id="SOP-EARTHQUAKE", title="Earthquake Response SOP", category="Hazard playbook",
        tags=["earthquake", "shaking", "collapse", "structural", "aftershock", "triage"],
        content=(
            "Strong ground shaking above MMI VI can damage reinforced-concrete buildings, especially older and informal "
            "structures. Immediately after shaking stops, declare a structural exclusion zone around collapsed buildings "
            "and route search-and-rescue, fire and medical teams in that order. Expect gas leaks and broken water mains: "
            "deploy hazmat and engineering units after life rescue. Triage casualties using START: immediate, delayed, "
            "minor and expectant. Establish field hospitals near but not inside damaged hospital buildings. Do not "
            "re-enter structures until rapid structural triage is complete. Anticipate aftershocks; keep evacuation "
            "corridors clear and inspect bridges. Communicate in plain language, counter rumours and record missing persons."
        ),
    ),
    Document(
        id="SOP-LANDSLIDE", title="Landslide & Slope Failure SOP", category="Hazard playbook",
        tags=["landslide", "slope", "rainfall", "hills", "debris", "cordon"],
        content=(
            "Prolonged intense rainfall on slopes steeper than 15 degrees with saturated soil creates debris-flow risk. "
            "Cordon the slope toe and crest, evacuate downslope dwellings first and close hillside roads. Search-and-rescue "
            "teams must use slope monitors and lookouts while digging; never operate beneath an unstable scarp. Engineering "
            "units should divert runoff and install temporary drainage, not heavy fill, until the slope stabilises. "
            "Relocate evacuated households to shelters outside the runout path. Watch for secondary slides after "
            "continued rainfall. Re-open roads only after geotechnical inspection. Communicate the runout zone clearly "
            "using local landmarks and ward maps."
        ),
    ),
    Document(
        id="SOP-WILDFIRE", title="Wildfire Response SOP", category="Hazard playbook",
        tags=["wildfire", "forest", "interface", "smoke", "evacuation", "wind"],
        content=(
            "At the wildland-urban interface, wildfire risk rises sharply when humidity drops below 35%, temperature "
            "exceeds 40°C and wind exceeds 40 km/h. Evacuate the interface fringe in phases using roads perpendicular to "
            "expected fire spread, never downhill or through narrow forest edges. Position fire crews upwind and protect "
            "escape routes first. Move people with respiratory illness away from smoke; open clean-air shelters. Shut "
            "down power distribution lines on the fire perimeter. Police units manage cordons and contraflow. Drone recon "
            "tracks spot fires. Re-entry only after the incident commander declares the perimeter contained; monitor "
            "smouldering hot spots for at least 24 hours."
        ),
    ),
    Document(
        id="SOP-HAZMAT", title="Industrial Accident & Hazmat SOP", category="Hazard playbook",
        tags=["industrial", "hazmat", "chemical", "plume", "containment", "runoff"],
        content=(
            "For a chemical release, establish hot, warm and cold zones and approach from upwind. Only fully protected "
            "hazmat teams enter the hot zone. If flooding coincides with an industrial storage site, assume contaminated "
            "runoff is moving downstream; isolate stormwater drains, boom the nullah and issue an avoid-contact and "
            "boil-water advisory. Evacuate or shelter-in-place downwind based on wind direction and plume travel time. "
            "Decontaminate casualties before they enter medical facilities. Fire crews cool pressurised vessels; "
            "engineering teams stop the source only when safe. Sample air and water, log exposure and keep the public "
            "informed with simple, actionable instructions."
        ),
    ),
    Document(
        id="SOP-TRIAGE", title="Incident Triage & Priority Framework", category="Decision policy",
        tags=["triage", "priority", "SLA", "fuzzy", "critical", "P1", "P2", "escalation"],
        content=(
            "Incident urgency is assessed with three inputs: life threat, population impact and time pressure, using the "
            "Mamdani fuzzy inference system with a 27-rule base. P1 Critical (score 75-100) carries a 15-minute response "
            "SLA and includes trapped or missing people under life-threatening conditions, mass casualties and collapse "
            "risk. P2 Urgent (55-74) has a 30-minute SLA: serious injury, large stranded groups or rapidly deteriorating "
            "hazards. P3 Priority (32-54) has a 60-minute SLA. P4 Routine (below 32) has a 120-minute SLA. Social "
            "vulnerability applies a bounded equity adjustment. Unresolved incidents escalate automatically as time "
            "pressure rises. If a P1 cannot be covered with available capability, escalate to mutual aid immediately."
        ),
    ),
    Document(
        id="SOP-SHELTER", title="Shelter Management SOP", category="Operations",
        tags=["shelter", "capacity", "occupancy", "evacuation", "relief", "vulnerable"],
        content=(
            "Open shelters when a severe-risk ward must evacuate or when a red alert is issued. Track occupancy every "
            "30 minutes. At 70% occupancy start overflow planning; at 85% divert new arrivals to the least-utilised "
            "shelter with a safe hazard-aware route. Every reception shelter needs a medical post, potable water, "
            "sanitation, lighting, a generator and an accessible space. Register arrivals by household and reunite "
            "unaccompanied children through child-protection focal points. Keep pets in a separate area. Use the "
            "suitability score — travel time, hazard exposure and occupancy — to choose destinations. Do not promise "
            "capacity that is not confirmed by the shelter manager."
        ),
    ),
    Document(
        id="SOP-DISPATCH", title="Resource Dispatch & Mutual Aid SOP", category="Operations",
        tags=["dispatch", "resources", "allocation", "unit", "eta", "mutual aid", "coverage"],
        content=(
            "Allocate units by solving a maximum-weight bipartite matching between capability slots and available units. "
            "Priority weight is 100 for P1, 72 for P2, 46 for P3 and 22 for P4; utility also rewards readiness and "
            "penalises hazard-aware ETA. Deployed and maintenance units are unavailable. Do not strip the last rescue boat "
            "from a severe-risk ward without commander approval. When a capability gap remains, request mutual aid from "
            "neighbouring districts with an explicit capability, staging point and radio channel. Every dispatch record "
            "must include unit ID, incident ID, route ETA and a review time. Re-optimise when an incident is resolved, "
            "escalated or added."
        ),
    ),
    Document(
        id="SOP-COMMS", title="Alert Levels & Public Communication SOP", category="Decision policy",
        tags=["alert", "red", "orange", "yellow", "communication", "rumour", "warning"],
        content=(
            "Alert levels: Red means act now — life-threatening hazard is occurring or imminent; Orange means prepare — "
            "hazard is likely and vulnerable locations should pre-position; Yellow means monitor and stay informed. "
            "Messages must state what is happening, where, what people should do, by when and where to get help. Use "
            "local ward names and landmarks, not only technical labels. Issue messages in Marathi, Hindi and English, "
            "and through SMS, ward control rooms, community radio and social media. Update at least every 30 minutes "
            "during a Red alert. Correct misinformation quickly and do not publish unverified casualty numbers."
        ),
    ),
    Document(
        id="SOP-HOSPITAL", title="Hospital Surge & Medical Coordination SOP", category="Operations",
        tags=["hospital", "surge", "medical", "triage", "ICU", "ambulance"],
        content=(
            "When a trauma hospital crosses 85% bed occupancy, activate surge protocol: add observation beds, discharge "
            "stable patients, ring-fence 20% of ICU capacity for incoming casualties and request mutual-aid medical teams. "
            "Pre-position medical strike teams at shelters and near severe-risk wards. Route minor injuries to primary "
            "health centres and keep trauma bays for P1 casualties. Track oxygen, blood and dialysis capacity. Establish "
            "a field triage post outside a hospital if the emergency department itself is at risk from flooding or "
            "structural damage. Share load status with the operations centre every 15 minutes during a Red alert."
        ),
    ),
]

_DOC_FREQ: Counter[str] = Counter()
for _doc in CORPUS:
    for _term in set(_doc.tokens):
        _DOC_FREQ[_term] += 1
_AVG_LEN = sum(len(d.tokens) for d in CORPUS) / max(1, len(CORPUS))


def bm25_search(query: str, k: int = 3) -> list[dict[str, Any]]:
    """Rank SOP documents against a query using BM25 (k1=1.5, b=0.75)."""
    terms = _tokenize(query)
    if not terms:
        return []
    n_docs = len(CORPUS)
    k1, b = 1.5, 0.75
    scored: list[tuple[float, Document]] = []
    for doc in CORPUS:
        tf = Counter(doc.tokens)
        score = 0.0
        for term in terms:
            freq = tf.get(term, 0)
            if freq == 0:
                continue
            df = _DOC_FREQ.get(term, 0)
            idf = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
            denom = freq + k1 * (1.0 - b + b * len(doc.tokens) / _AVG_LEN)
            score += idf * (freq * (k1 + 1.0) / denom)
        if score > 0:
            scored.append((score, doc))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    top_score = scored[0][0] if scored else 1.0
    results: list[dict[str, Any]] = []
    for raw, doc in scored[:k]:
        results.append({
            "id": doc.id,
            "title": doc.title,
            "category": doc.category,
            "score": round(raw / top_score, 3),
            "tags": doc.tags,
            "excerpt": doc.content[:260] + ("…" if len(doc.content) > 260 else ""),
            "content": doc.content,
        })
    return results


def corpus_stats() -> dict[str, Any]:
    return {
        "documents": len(CORPUS),
        "terms": len(_DOC_FREQ),
        "retriever": "BM25 (k1=1.5, b=0.75)",
        "categories": sorted({doc.category for doc in CORPUS}),
    }
