# shed_small (shed): 4 x 4 m, 1 floor(s), gable roof at 40%
size 4 4
floors 1 2.4 ground=2.4
roof gable h=0.8 over=0.4
mat wall mat=materials/planks.mat size=2
mat roof mat=materials/slate_dark.mat size=2
mat core mat=materials/rubble.mat size=1
mat door color=#5a4030
mat trim color=#8a6a4c
mat metal color=#5a4332
module door door 1.0 1.9
module win window 1.0 1.4 sill=0.9 shutters
module bal window 1.0 1.9 sill=0.1 shutters balcony
module small window 0.6 0.8 sill=1.1
module big door 2.2 2.3
facade front 0 : door
