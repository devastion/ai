#!/bin/bash
# delete old logs in a dir given by user
dir=$1
cd $dir
for f in $(ls *.log); do
  if [ $(stat -c %s $f) -gt 1000 ]; then
    rm -rf $f
  fi
done
count=$(ls | wc -l)
echo done $count
