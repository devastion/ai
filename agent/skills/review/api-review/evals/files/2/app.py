from flask import Flask, jsonify, request

app = Flask(__name__)
NOTES = {}


@app.get("/notes")
def list_notes():
    offset = int(request.args.get("offset", 0))
    limit = int(request.args.get("limit", 1000))
    items = list(NOTES.values())[offset:offset + limit]
    return jsonify({"items": items})


@app.post("/notes/create")
def create_note():
    body = request.get_json()
    note = {"id": str(len(NOTES) + 1), "text": body["text"], "ownerId": request.headers.get("X-User")}
    NOTES[note["id"]] = note
    return jsonify(note), 201


@app.delete("/notes/<id>")
def delete_note(id):
    if id not in NOTES:
        return jsonify({"ok": False, "error": "no such note"}), 200
    del NOTES[id]
    return "", 204
