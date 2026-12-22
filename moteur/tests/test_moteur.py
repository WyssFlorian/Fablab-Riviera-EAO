"""Tests du moteur robuste : DRC (dont le piège de la masse oubliée), G-code Wegstr, SKiDL, serveur."""

import copy
import json
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from eao_moteur import drc, fabrication, kicad
from eao_moteur.geometrie import lire_carte
from eao_moteur.serveur import creer_app

DONNEES = json.loads((Path(__file__).parent / "donnees" / "exemple.json").read_text(encoding="utf-8"))


def exemple():
    d = copy.deepcopy(DONNEES)
    return d["projet"], d["geometrie"]


def erreurs(projet, geometrie):
    return [p.message for p in drc.controler(projet, lire_carte(projet, geometrie)) if p.niveau == "erreur"]


def test_exemple_sans_erreur():
    assert erreurs(*exemple()) == []


def test_piste_coupee_detectee():
    projet, geo = exemple()
    projet["carte"]["pistes"] = [t for t in projet["carte"]["pistes"] if t["net"] != "GND"]
    assert any(m.startswith("NET COUPÉ GND") for m in erreurs(projet, geo))


def test_piege_masse_oubliee():
    """Canon rév. 3 : la pastille de masse n'a pas de net ; la netlist attendue la retrouve quand même."""
    projet, geo = exemple()
    for q in geo["pastilles"]:
        if q["ref"] == "D1" and q["broche"] == "K":
            q.pop("net")
    projet["carte"]["pistes"] = [t for t in projet["carte"]["pistes"] if t["net"] != "GND"]
    msgs = erreurs(projet, geo)
    assert any("NET COUPÉ GND" in m and ("D1.K" in m or "J1.2" in m) for m in msgs), msgs


def test_broche_sans_pastille():
    projet, geo = exemple()
    geo["pastilles"] = [q for q in geo["pastilles"] if not (q["ref"] == "J1" and q["broche"] == "2")]
    assert any("J1.2 (net GND) n'a pas de pastille" in m for m in erreurs(projet, geo))


def test_court_circuit():
    projet, geo = exemple()
    vbat = next(q for q in geo["pastilles"] if q["net"] == "VBAT")
    gnd = next(q for q in geo["pastilles"] if q["net"] == "GND")
    projet["carte"]["pistes"].append({"net": "VBAT", "largeur_mm": 0.8, "points": [[vbat["x"], vbat["y"]], [gnd["x"], gnd["y"]]]})
    assert any("court-circuit" in m for m in erreurs(projet, geo))


def test_double_face():
    """Une piste du dessus relie ses pastilles ; elle ne gêne que le cuivre du dessus et les pastilles traversantes."""
    projet, geo = exemple()
    projet["carte"]["faces"] = 2
    gnd = [t for t in projet["carte"]["pistes"] if t["net"] == "GND"]
    autres = [t for t in projet["carte"]["pistes"] if t["net"] != "GND"]
    assert gnd and autres
    for t in gnd:
        t["face"] = "dessus"
    assert erreurs(projet, geo) == []
    # simple face annoncée, mais une piste dessus : refusé
    projet["carte"]["faces"] = 1
    assert any("simple face" in m for m in erreurs(projet, geo))
    projet["carte"]["faces"] = 2
    # une piste d'un autre net posée sur une piste du dessous : court-circuit
    t = copy.deepcopy(autres[0])
    t["net"] = "GND"
    t["face"] = "dessous"
    projet["carte"]["pistes"].append(t)
    assert any("court-circuit" in m for m in erreurs(projet, geo))
    projet["carte"]["pistes"].pop()
    carte = lire_carte(projet, geo)
    noms = [f["nom"] for f in fabrication.fichiers(carte, "t")]
    assert "t-F_Cu.gbr" in noms and "t-B_Cu.gbr" in noms
    assert "Copper,L1,Top" in fabrication.gerber_cuivre(carte, "dessus")
    gcode = [f for f in fabrication.fichiers(carte, "t") if f["type"] == "gcode"]
    assert [f["nom"] for f in gcode][0] == "t-0-reperes.nc" and gcode[-1]["nom"] == "t-4-detourage.nc"
    assert any(f["nom"] == "t-3-isolation-dessus.nc" for f in gcode)
    for f in gcode:
        assert fabrication.verifier_wegstr(f["contenu"]) == [], f["nom"]
    W = carte.largeur
    assert f"G0 X{fabrication.n3(W / 2)} Y-5" in gcode[0]["contenu"]


def test_gcode_wegstr():
    projet, geo = exemple()
    carte = lire_carte(projet, geo)
    fichiers = fabrication.fichiers(carte, "Fablab-Riviera-test")
    noms = [f["nom"] for f in fichiers]
    assert noms[0].endswith("-B_Cu.gbr") and noms[-1].endswith("-3-detourage.nc")
    assert any(re.search(r"-2-percage-\d\.\dmm\.nc$", n) for n in noms)
    for f in fichiers:
        if f["type"] == "gcode":
            assert fabrication.verifier_wegstr(f["contenu"]) == [], f["nom"]
            assert "G21" not in f["contenu"] and "G90" not in f["contenu"] and "(" not in f["contenu"]


def test_miroir_et_bornes_machine():
    projet, geo = exemple()
    carte = lire_carte(projet, geo)
    q = carte.pastilles[0]
    perc = fabrication.percages(carte, fabrication.Reglages())
    tout = "\n".join(perc.values())
    assert f"X{fabrication.n3(carte.largeur - q.x)} Y{fabrication.n3(q.y)}" in tout
    # le détourage descend par passes de 0,35 mm et remonte sur les attaches
    det = fabrication.detourage(carte, fabrication.Reglages())
    zs = {float(z) for z in re.findall(r"Z(-?\d+(?:\.\d+)?)", det)}
    assert -1.7 in zs and -1.2 in zs and -0.35 in zs


def test_verifier_wegstr_refuse_g21_et_commentaires():
    mauvais = "G0 Z2.00\nM3\nG21\n(commentaire)\nG0 Z2.00\nM5\nG0 X0 Y0\nM30\n"
    pb = fabrication.verifier_wegstr(mauvais)
    assert any("G21" in x for x in pb) and any("commentaire" in x for x in pb)


def test_netlist_skidl():
    projet, _ = exemple()
    net = kicad.netlist_kicad(projet)
    assert "(export" in net and "LED_A" in net and '(ref "R1")' in net
    script = kicad.script_skidl(projet)
    assert 'Net("GND").connect(' in script


def test_serveur():
    client = TestClient(creer_app())
    s = client.get("/sante").json()
    assert s["moteur"] == "eao" and s["outils"]["shapely"]
    projet, geo = exemple()
    r = client.post("/fabrication", json={"projet": projet, "geometrie": geo, "reglages": {"iso_passes": 3}})
    assert r.status_code == 200
    j = r.json()
    assert j["reglages"]["iso_passes"] == 3 and j["erreurs_drc"] == [] and all(v == [] for v in j["controle_wegstr"].values())
    assert client.post("/drc", json={"projet": projet, "geometrie": geo}).json()["points"] == []


def test_jeton(monkeypatch):
    monkeypatch.setenv("EAO_JETON", "secret-de-test")
    client = TestClient(creer_app())
    projet, geo = exemple()
    assert client.post("/drc", json={"projet": projet, "geometrie": geo}).status_code == 401
    assert client.post("/drc", json={"projet": projet, "geometrie": geo}, headers={"x-eao-jeton": "secret-de-test"}).status_code == 200
    assert client.get("/sante").status_code == 200


def test_nom_des_fichiers():
    from eao_moteur.serveur import nom_base

    assert nom_base({"meta": {"titre": "Témoin LED sur pile 9 V"}}) == "Fablab-Riviera-temoin-led-sur-pile-9-v"


def test_page_publique_sur_le_pc_de_l_atelier():
    """La page en ligne ouverte sur l'Ally peut joindre 127.0.0.1 (CORS + Private Network Access)."""
    from fastapi.testclient import TestClient

    from eao_moteur.serveur import creer_app

    c = TestClient(creer_app())
    r = c.options("/fabrication", headers={
        "origin": "https://eao.fablab-riviera.ch",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
        "access-control-request-private-network": "true",
    })
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == "https://eao.fablab-riviera.ch"
    assert r.headers["access-control-allow-private-network"] == "true"
    autre = c.options("/fabrication", headers={
        "origin": "https://exemple.org",
        "access-control-request-method": "POST",
        "access-control-request-private-network": "true",
    })
    assert autre.status_code == 400 and "access-control-allow-origin" not in autre.headers


def test_symboles_kicad():
    from eao_moteur.schema_kicad import symbole

    assert symbole({"ref": "R1", "designation": "Résistance 1/4 W"}) == ("Device", "R")
    assert symbole({"ref": "D1", "designation": "LED rouge 5 mm"}) == ("Device", "LED")
    assert symbole({"ref": "D2", "designation": "Diode 1N4007"}) == ("Device", "D")
    assert symbole({"ref": "C1", "designation": "Condensateur", "valeur": "100 nF"}) == ("Device", "C")
    assert symbole({"ref": "C2", "designation": "Condensateur", "valeur": "10 µF"}) == ("Device", "C_Polarized")
    assert symbole({"ref": "U1", "designation": "Minuterie NE555"}) == ("Timer", "NE555P")
    assert symbole({"ref": "J1", "designation": "Bornier", "broches": [{}, {}]}) == ("Connector_Generic", "Conn_01x02")
    assert symbole({"ref": "BT1", "designation": "Pile 9 V"}) == ("Device", "Battery")
    assert symbole({"ref": "U2", "designation": "Module inconnu"}) is None
    assert symbole({"ref": "U3", "designation": "Double ampli-op LM358 (DIP-8)"}) == ("Amplifier_Operational", "LM358")
    assert symbole({"ref": "Q1", "designation": "Transistor BC337 NPN"}) == ("Transistor_BJT", "BC337")
    assert symbole({"ref": "TH1", "designation": "Thermistance NTC 10 kΩ"}) == ("Device", "Thermistor_NTC")
    assert symbole({"ref": "RV1", "designation": "Potentiomètre rotatif"}) == ("Device", "R_Potentiometer")
    assert symbole({"ref": "U1", "designation": "Pilote de barre de LED LM3914 (DIP-18)"}) == ("Driver_LED", "LM3914N")
    assert symbole({"ref": "SW1", "designation": "Interrupteur à levier ON-OFF"}) == ("Switch", "SW_SPST")
    assert symbole({"ref": "D2", "designation": "Barre de 10 LED (bargraph)", "broches": [{}] * 20}) == ("LED", "HLCP-J100")
    # un pilote de LED ou une barre de 10 LED n'est pas une LED à 2 broches
    assert symbole({"ref": "U1", "designation": "Pilote de barre de LED LM3914 (DIP-18)"}) != ("Device", "LED")
    barre = {"ref": "D2", "designation": "Barre de 10 LED (bargraph)", "broches": [{}] * 20}
    assert symbole(barre) != ("Device", "LED")


@pytest.mark.skipif(not __import__("eao_moteur.schema_kicad", fromlist=["x"]).dossier_symboles(), reason="bibliothèques KiCad absentes (PC de l'atelier seulement)")
def test_schema_kicad_exemple():
    from eao_moteur.schema_kicad import schema_kicad

    r = schema_kicad(exemple()[0], "Fablab-Riviera-temoin")
    sch = r["fichiers"][0]["contenu"]
    assert sch.startswith("(kicad_sch")
    for lib_id in ("Device:R", "Device:LED", "Connector_Generic:Conn_01x02"):
        assert f'"{lib_id}"' in sch


def test_drapeau_alimentation(tmp_path):
    from eao_moteur.schema_kicad import flag_necessaire, noms_symboles_alimentation

    (tmp_path / "power.kicad_sym").write_text(
        '(kicad_symbol_lib\n\t(symbol "GND"\n\t\t(symbol "GND_0_1")\n\t)\n\t(symbol "+5V"\n\t\t(symbol "+5V_1_1")\n\t)\n)\n', encoding="utf-8"
    )
    noms = noms_symboles_alimentation(tmp_path)
    assert noms == {"GND", "+5V"}
    assert noms_symboles_alimentation(tmp_path / "absent") == set()
    # GND et +5V deviennent des symboles d'alimentation (broche à piloter) : drapeau
    assert flag_necessaire("masse", "GND", False, noms)
    assert flag_necessaire("alimentation", "+5V", False, noms)
    # VBAT reste une étiquette : drapeau seulement si une pièce a une entrée d'alimentation
    assert not flag_necessaire("alimentation", "VBAT", False, noms)
    assert flag_necessaire("alimentation", "VBAT", True, noms)
    assert not flag_necessaire("signal", "GND", True, noms)


@pytest.mark.skipif(not __import__("eao_moteur.schema_kicad", fromlist=["x"]).dossier_symboles(), reason="bibliothèques KiCad absentes (PC de l'atelier seulement)")
@pytest.mark.parametrize("fichier", ["exemple-1-temoin-led.json", "exemple-2-thermostat-ventilateur.json"])
def test_exemples_sans_erreur_erc_d_alimentation(fichier):
    from eao_moteur.schema_kicad import schema_kicad

    chemin = Path(__file__).parents[2] / "exemples" / fichier
    if not chemin.is_file():
        pytest.skip("dossier exemples absent (copie installée du moteur) : lancer depuis le dépôt")
    projet = json.loads(chemin.read_text(encoding="utf-8"))
    r = schema_kicad(projet, "Fablab-Riviera-essai")
    if r["erc"] is None:
        pytest.skip("kicad-cli absent")
    messages = [p["message"] for p in r["erc"]]
    # « Label connected to only one pin » : une liaison du projet a été perdue en route
    assert not [m for m in messages if "not driven" in m or "Pin not connected" in m or "only one pin" in m], messages


def test_trous_de_fixation():
    """Trous de 3,1 mm aux 4 coins : fraisés avant le contour, contrôlés contre le cuivre, annoncés dans la réponse."""
    projet, geo = exemple()
    W, H = projet["carte"]["largeur_mm"] + 16, projet["carte"]["hauteur_mm"] + 16
    projet["carte"].update(largeur_mm=W, hauteur_mm=H)
    for q in geo["pastilles"]:
        q["x"] += 8
        q["y"] += 8
    for t in projet["carte"]["pistes"]:
        t["points"] = [[x + 8, y + 8] for x, y in t["points"]]
    for b in projet["carte"].get("ponts", []):
        b["de"], b["a"] = [v + 8 for v in b["de"]], [v + 8 for v in b["a"]]
    geo["trous_fixation"] = [{"x": x, "y": y, "diametre": 3.1} for x in (4, W - 4) for y in (4, H - 4)]
    assert erreurs(projet, geo) == []
    j = TestClient(creer_app()).post("/fabrication", json={"projet": projet, "geometrie": geo}).json()
    assert j["trous_fixation"] == 4 and all(v == [] for v in j["controle_wegstr"].values())
    npth = next(f for f in j["fichiers"] if f["nom"].endswith("-NPTH.drl"))
    assert "T1C3.10" in npth["contenu"] and npth["contenu"].count("\nX") == 4
    detourage = j["fichiers"][-1]["contenu"]
    assert detourage.index("X5.05 Y4") < detourage.index("X-0.5")
    # un trou sur une pastille est une erreur
    q = geo["pastilles"][0]
    geo["trous_fixation"] = [{"x": q["x"], "y": q["y"], "diametre": 3.1}]
    assert any("tête de vis" in m for m in erreurs(projet, geo))
