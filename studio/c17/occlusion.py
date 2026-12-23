from _shared.contact import bake


def bake_contact(exterior, deck, load):
    def meshes(root):
        return [obj for obj in root.children_recursive if obj.type == "MESH"]

    moving = {"CargoRamp", "AftDoor", "CargoHold"}
    bake([obj for obj in meshes(exterior) if obj.name not in moving], 2.44, 0.67, 32)
    for obj in meshes(exterior):
        if obj.name in moving:
            bake([obj], 0.75, 0.82, 32)
    bake(meshes(deck), 0.44, 0.81, 28)
    bake([obj for obj in meshes(load) if obj.name != "DistantSupplies"], 0.271, 0.87, 42)
