from flask import Flask, request, jsonify
from flask_cors import CORS
from cleanedEngine import (
    GameState, ALIGNMENT,
    And, Or, Not, Implies,
    IsRole, IsAlignment, AtLeastXAlignment, ExactlyOneIs
)

app = Flask(__name__)
CORS(app)
gs: GameState = None  # active game, set by /init


# ── helpers ────────────────────────────────────────────────────────────────────

def require_game():
    """Return error response if no game is active."""
    if gs is None:
        return jsonify({"error": "No active game. POST /init first."}), 400
    return None

def build_constraint(data: dict):
    """
    Turn a JSON constraint description into a constraint object.

    Supported types:
        {"type": "IsRole",            "player": "Alice", "role": "Merlin"}
        {"type": "IsAlignment",       "player": "Alice", "alignment": "Spy"}
        {"type": "AtLeastXAlignment", "players": [...],  "x": 1, "alignment": "Spy"}
        {"type": "ExactlyOneIs",      "players": [...],  "role": "Lover"}
        {"type": "Not",               "constraint": {...}}
        {"type": "Or",                "constraints": [{...}, {...}]}
        {"type": "And",               "constraints": [{...}, {...}]}
        {"type": "Implies",           "antecedent": {...}, "consequent": {...}}
    """
    t = data.get("type")

    if t == "IsRole":
        return IsRole(data["player"], data["role"])

    elif t == "IsAlignment":
        return IsAlignment(data["player"], data["alignment"])

    elif t == "AtLeastXAlignment":
        return AtLeastXAlignment(data["players"], data["x"], data["alignment"])

    elif t == "ExactlyOneIs":
        return ExactlyOneIs(data["players"], data["role"])

    elif t == "Not":
        return Not(build_constraint(data["constraint"]))

    elif t == "Or":
        return Or([build_constraint(c) for c in data["constraints"]])

    elif t == "And":
        return And([build_constraint(c) for c in data["constraints"]])

    elif t == "Implies":
        return Implies(
            build_constraint(data["antecedent"]),
            build_constraint(data["consequent"])
        )

    else:
        raise ValueError(f"Unknown constraint type: '{t}'")


def format_summary(worlds, names):
    """Turn a world list into a JSON-friendly summary."""
    if not worlds:
        return {"world_count": 0, "players": {}}
    probs = gs.alignment_probs(worlds)
    return {
        "world_count": len(worlds),
        "players": {
            name: {
                "spy_prob": round(probs[name], 4),
                "alignment": (
                    "Spy" if probs[name] > 0.66 else
                    "Res" if probs[name] < 0.34 else
                    "Unsure"
                )
            }
            for name in names
        }
    }


# ── routes ─────────────────────────────────────────────────────────────────────

@app.route("/init", methods=["POST"])
def init():
    """
    Start a new game.
    Body: {"names": ["Alice", "Bob", ...]}  (10 names)
    Names are optional — defaults to ["1","2",...,"10"].
    """
    global gs
    data = request.get_json(force=True)
    names = data.get("names", [str(i) for i in range(1, 11)])

    if len(names) != 10:
        return jsonify({"error": "Exactly 10 names required."}), 400

    gs = GameState(names)
    return jsonify({
        "status": "Game initialized.",
        "names": names,
        "total_worlds": len(gs.all_worlds)
    })


@app.route("/summary", methods=["GET"])
def summary():
    """
    Return world counts and spy probabilities.
    Optional query param: ?pov=Alice  (returns Alice's masked view)
    """
    err = require_game()
    if err: return err

    pov = request.args.get("pov")

    if pov:
        if pov not in gs.names:
            return jsonify({"error": f"Unknown player: '{pov}'"}), 400
        worlds = gs.worlds_from_pov(pov)
        label = f"{pov}'s view"
    else:
        worlds = gs.possible_worlds()
        label = "shared"

    return jsonify({"view": label, **format_summary(worlds, gs.names)})


@app.route("/add_hard", methods=["POST"])
def add_hard():
    """
    Add a hard constraint.
    Body: {"label": "my_label", "constraint": {...}}
    label is optional.
    """
    err = require_game()
    if err: return err

    data = request.get_json(force=True)
    label = data.get("label")

    try:
        c = build_constraint(data["constraint"])
    except (KeyError, ValueError) as e:
        return jsonify({"error": str(e)}), 400

    gs.add_hard(c, label=label)
    worlds = gs.possible_worlds()
    return jsonify({
        "status": "Hard constraint added.",
        "label": label,
        "constraint": str(c),
        "worlds_remaining": len(worlds)
    })


@app.route("/add_soft", methods=["POST"])
def add_soft():
    """
    Add a soft constraint to a player's mask.
    Body: {"player": "Alice", "label": "my_label", "constraint": {...}}
    """
    err = require_game()
    if err: return err

    data = request.get_json(force=True)
    player = data.get("player")
    label = data.get("label")

    if not player:
        return jsonify({"error": "Missing 'player' field."}), 400
    if player not in gs.names:
        return jsonify({"error": f"Unknown player: '{player}'"}), 400

    try:
        c = build_constraint(data["constraint"])
    except (KeyError, ValueError) as e:
        return jsonify({"error": str(e)}), 400

    gs.add_soft(player, c, label=label)
    worlds = gs.worlds_from_pov(player)
    return jsonify({
        "status": "Soft constraint added.",
        "player": player,
        "label": label,
        "constraint": str(c),
        "worlds_in_pov": len(worlds)
    })


@app.route("/remove_hard", methods=["DELETE"])
def remove_hard():
    """
    Remove a hard constraint by label.
    Body: {"label": "my_label"}
    """
    err = require_game()
    if err: return err

    data = request.get_json(force=True)
    label = data.get("label")
    if not label:
        return jsonify({"error": "Missing 'label' field."}), 400

    try:
        gs.remove_hard(label)
    except ValueError as e:
        return jsonify({"error": str(e)}), 404

    return jsonify({
        "status": "Hard constraint removed.",
        "label": label,
        "worlds_remaining": len(gs.possible_worlds())
    })


@app.route("/remove_soft", methods=["DELETE"])
def remove_soft():
    """
    Remove a soft constraint by player + label.
    Body: {"player": "Alice", "label": "my_label"}
    """
    err = require_game()
    if err: return err

    data = request.get_json(force=True)
    player = data.get("player")
    label = data.get("label")

    if not player or not label:
        return jsonify({"error": "Missing 'player' or 'label' field."}), 400

    try:
        gs.remove_soft(player, label)
    except ValueError as e:
        return jsonify({"error": str(e)}), 404

    return jsonify({
        "status": "Soft constraint removed.",
        "player": player,
        "label": label,
        "worlds_in_pov": len(gs.worlds_from_pov(player))
    })


@app.route("/constraints", methods=["GET"])
def constraints():
    """List all active constraints."""
    err = require_game()
    if err: return err

    return jsonify({
        "hard": [{"label": l, "constraint": str(c)} for l, c in gs.hard_constraints],
        "soft": {
            name: [{"label": l, "constraint": str(c)} for l, c in masks]
            for name, masks in gs.player_masks.items()
            if masks
        }
    })


# ── run ────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    app.run(port=5000, debug=True)
