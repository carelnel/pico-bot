// One finished STL on its own, lying as it prints. Only used by pictures.sh.
name = "body_front";
dark = false;
color(dark ? [0.25, 0.26, 0.29] : [0.90, 0.89, 0.86]) import(str("../stl/", name, ".stl"), convexity = 10);
